/**
 * Tests for git operations
 * These are integration tests that use actual git commands
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import * as git from '../../vault/git.js'

/**
 * Helper to set up a git repo with signing disabled
 */
async function setupTestRepo(repoDir: string): Promise<void> {
    await $`git init ${repoDir}`.quiet()
    await $`git -C ${repoDir} config user.email "test@test.com"`.quiet()
    await $`git -C ${repoDir} config user.name "Test User"`.quiet()
    // Completely disable all signing
    await $`git -C ${repoDir} config commit.gpgsign false`.quiet()
    await $`git -C ${repoDir} config tag.gpgsign false`.quiet()
    await $`git -C ${repoDir} config gpg.program /bin/true`.quiet()
}

describe('git operations', () => {
    let tempDir: string
    let repoDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'git-test-'))
        repoDir = join(tempDir, 'repo')
        await mkdir(repoDir)

        await setupTestRepo(repoDir)

        // Create initial commit without signing
        await writeFile(join(repoDir, 'README.md'), '# Test Repo\n')
        await $`git -C ${repoDir} add .`.quiet()
        await $`git -C ${repoDir} commit --no-gpg-sign -m "Initial commit"`.quiet()
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

    describe('isRepo', () => {
        it('should return true for a git repository', async () => {
            const result = await git.isRepo(repoDir)
            expect(result).toBe(true)
        })

        it('should return false for non-git directory', async () => {
            const nonRepoDir = join(tempDir, 'not-a-repo')
            await mkdir(nonRepoDir)

            const result = await git.isRepo(nonRepoDir)
            expect(result).toBe(false)
        })
    })

    describe('getCurrentBranch', () => {
        it('should return current branch name', async () => {
            const result = await git.getCurrentBranch(repoDir)
            // Default branch might be "main" or "master"
            expect(result === 'main' || result === 'master').toBe(true)
        })

        it('should return null for non-git directory', async () => {
            const nonRepoDir = join(tempDir, 'not-a-repo')
            await mkdir(nonRepoDir)

            const result = await git.getCurrentBranch(nonRepoDir)
            expect(result).toBe(null)
        })
    })

    describe('status', () => {
        it('should return empty for clean repo', async () => {
            const result = await git.status(repoDir)
            expect(result.success).toBe(true)
            expect(result.output).toBe('')
        })

        it('should show untracked files', async () => {
            await writeFile(join(repoDir, 'new-file.md'), 'content')

            const result = await git.status(repoDir)
            expect(result.success).toBe(true)
            expect(result.output).toContain('new-file.md')
        })

        it('should show modified files', async () => {
            await writeFile(join(repoDir, 'README.md'), '# Modified\n')

            const result = await git.status(repoDir)
            expect(result.success).toBe(true)
            expect(result.output).toContain('README.md')
        })
    })

    describe('add', () => {
        it('should stage a file', async () => {
            await writeFile(join(repoDir, 'new-file.md'), 'content')

            const result = await git.add(repoDir, 'new-file.md')
            expect(result.success).toBe(true)

            // Verify file is staged
            const status = await $`git -C ${repoDir} diff --cached --name-only`.quiet().text()
            expect(status).toContain('new-file.md')
        })

        it('should fail for non-existent file', async () => {
            const result = await git.add(repoDir, 'does-not-exist.md')
            expect(result.success).toBe(false)
        })
    })

    describe('commit', () => {
        it('should fail with nothing to commit', async () => {
            const result = await git.commit(repoDir, 'Empty commit')
            expect(result.success).toBe(false)
        })
    })

    describe('pull', () => {
        it('should fail without remote', async () => {
            const result = await git.pull(repoDir)
            expect(result.success).toBe(false)
        })

        it('should accept rebase option', async () => {
            const result = await git.pull(repoDir, { rebase: true })
            expect(result.success).toBe(false)
        })
    })

    describe('push', () => {
        it('should fail without remote', async () => {
            const result = await git.push(repoDir)
            expect(result.success).toBe(false)
        })
    })

    describe('clone', () => {
        it('should fail for non-existent repo', async () => {
            const targetDir = join(tempDir, 'clone-target')

            const result = await git.clone('https://github.com/test/nonexistent-repo-12345', targetDir, 'fake-pat')

            expect(result.success).toBe(false)
        })

        it('should sanitize PAT from error messages', async () => {
            const targetDir = join(tempDir, 'clone-target-2')
            const sensitiveToken = 'ghp_SuperSecretToken12345'

            const result = await git.clone('https://github.com/test/nonexistent-repo-12345', targetDir, sensitiveToken)

            expect(result.success).toBe(false)
            // The PAT should be redacted from error messages
            expect(result.error).not.toContain(sensitiveToken)
            // Should contain redacted placeholder instead
            expect(result.error).toContain('[REDACTED]')
        })
    })
})

describe('git helper tests without commits', () => {
    let tempDir: string
    let repoDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'git-helper-test-'))
        repoDir = join(tempDir, 'repo')
        await mkdir(repoDir)
        await setupTestRepo(repoDir)

        // Create initial commit without signing
        await writeFile(join(repoDir, 'README.md'), '# Test Repo\n')
        await $`git -C ${repoDir} add .`.quiet()
        await $`git -C ${repoDir} commit --no-gpg-sign -m "Initial commit"`.quiet()
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

    it('should complete staging workflow', async () => {
        // Create files
        await mkdir(join(repoDir, 'notes'), { recursive: true })
        await writeFile(join(repoDir, 'notes/daily.md'), '# Daily Note\n')

        // Check status shows new file
        const statusBefore = await git.status(repoDir)
        expect(statusBefore.output).toContain('notes/')

        // Stage file
        const addResult = await git.add(repoDir, 'notes/daily.md')
        expect(addResult.success).toBe(true)

        // Verify staged
        const staged = await $`git -C ${repoDir} diff --cached --name-only`.quiet().text()
        expect(staged).toContain('notes/daily.md')
    })

    it('should detect git repo vs non-repo', async () => {
        const nonRepoDir = join(tempDir, 'not-repo')
        await mkdir(nonRepoDir)

        expect(await git.isRepo(repoDir)).toBe(true)
        expect(await git.isRepo(nonRepoDir)).toBe(false)
    })

    it('should get branch name', async () => {
        const branch = await git.getCurrentBranch(repoDir)
        expect(branch === 'main' || branch === 'master').toBe(true)
    })
})
