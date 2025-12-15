/**
 * Vault Initialization Failure Tests
 *
 * Tests for vault initialization edge cases, failures, and recovery scenarios.
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VaultManager, createVaultManagerFromEnv } from '../../vault/manager.js'
import * as git from '../../vault/git.js'

describe('VaultManager - Initialization Failures', () => {
    let tempDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'vault-init-test-'))
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

    describe('Clone Failures', () => {
        it('should handle authentication failure', async () => {
            const localPath = join(tempDir, 'auth-fail')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'invalid-token',
                localPath,
            })

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: Authentication failed for repository',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await expect(manager.initialize()).rejects.toThrow('Failed to clone vault')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })

        it('should handle repository not found', async () => {
            const localPath = join(tempDir, 'not-found')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/nonexistent',
                pat: 'test-token',
                localPath,
            })

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: repository not found',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await expect(manager.initialize()).rejects.toThrow('Failed to clone vault')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })

        it('should handle network timeout', async () => {
            const localPath = join(tempDir, 'timeout')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath,
            })

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: unable to access: Connection timed out',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await expect(manager.initialize()).rejects.toThrow('Failed to clone vault')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })

        it('should handle disk full error', async () => {
            const localPath = join(tempDir, 'disk-full')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath,
            })

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: Unable to create file: No space left on device',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await expect(manager.initialize()).rejects.toThrow('Failed to clone vault')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })
    })

    describe('Existing Repository Edge Cases', () => {
        it('should handle corrupted git repository', async () => {
            // Create a directory that looks like a repo but is corrupted
            await mkdir(join(tempDir, '.git'), { recursive: true })

            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            // isRepo returns true but pull fails due to corruption
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: not a git repository (or any parent up to mount point /)',
            })

            // Should not throw - warns but continues
            await manager.initialize()

            isRepoSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should handle detached HEAD state', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'You are not currently on a branch.',
            })

            // Should not throw
            await manager.initialize()

            isRepoSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should handle uncommitted changes blocking pull', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'error: Your local changes would be overwritten by merge',
            })

            // Should not throw
            await manager.initialize()

            isRepoSpy.mockRestore()
            pullSpy.mockRestore()
        })
    })

    describe('commitAndPush Edge Cases', () => {
        it('should handle commit with nothing to commit', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })
            const addSpy = spyOn(git, 'add').mockResolvedValue({
                success: true,
                output: '',
            })
            const commitSpy = spyOn(git, 'commit').mockResolvedValue({
                success: false,
                sha: '',
                error: 'nothing to commit, working tree clean',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(false)
            // Error comes directly from git.commit result
            expect(result.error).toContain('nothing to commit')

            pullSpy.mockRestore()
            addSpy.mockRestore()
            commitSpy.mockRestore()
        })

        it('should handle push with force push required', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })
            const addSpy = spyOn(git, 'add').mockResolvedValue({
                success: true,
                output: '',
            })
            const commitSpy = spyOn(git, 'commit').mockResolvedValue({
                success: true,
                sha: 'abc123',
            })
            const pushSpy = spyOn(git, 'push').mockResolvedValue({
                success: false,
                output: '',
                error: '[rejected] main -> main (non-fast-forward)',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(false)
            expect(result.sha).toBe('abc123') // Commit succeeded
            expect(result.error).toContain('failed to push')

            pullSpy.mockRestore()
            addSpy.mockRestore()
            commitSpy.mockRestore()
            pushSpy.mockRestore()
        })

        it('should continue after pull failure and fail on add', async () => {
            // Note: The pull() method doesn't propagate errors, it only logs warnings.
            // So if pull fails, commitAndPush continues and fails at the add step.
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Could not resolve host: github.com',
            })
            const addSpy = spyOn(git, 'add').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: not a git repository',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(false)
            expect(result.error).toContain('Failed to stage file')

            pullSpy.mockRestore()
            addSpy.mockRestore()
        })

        it('should handle add failure', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })
            const addSpy = spyOn(git, 'add').mockResolvedValue({
                success: false,
                output: '',
                error: 'fatal: pathspec did not match any files',
            })

            const result = await manager.commitAndPush('nonexistent.md', 'Test commit')

            expect(result.success).toBe(false)
            expect(result.error).toContain('Failed to stage file')

            pullSpy.mockRestore()
            addSpy.mockRestore()
        })
    })

    describe('onSessionConnect Edge Cases', () => {
        it('should handle pull failure gracefully', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Network unreachable',
            })

            // Should not throw
            await manager.onSessionConnect()

            pullSpy.mockRestore()
        })
    })
})

describe('createVaultManagerFromEnv - Edge Cases', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('should handle empty string for GITHUB_REPO_URL', () => {
        process.env.GITHUB_REPO_URL = ''
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createVaultManagerFromEnv()).toThrow('GITHUB_REPO_URL environment variable is required')
    })

    it('should handle empty string for GITHUB_PAT', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        process.env.GITHUB_PAT = ''

        expect(() => createVaultManagerFromEnv()).toThrow('GITHUB_PAT environment variable is required')
    })

    it('should handle whitespace-only VAULT_PATH', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        process.env.GITHUB_PAT = 'test-token'
        process.env.VAULT_PATH = '   '

        const manager = createVaultManagerFromEnv()
        // Whitespace path should be used as-is (or fall back to default)
        expect(manager.path).toBeDefined()
    })

    it('should handle special characters in GITHUB_PAT', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        process.env.GITHUB_PAT = 'ghp_abc123!@#$%^&*()'
        process.env.VAULT_PATH = '/data/vault'

        const manager = createVaultManagerFromEnv()
        expect(manager.path).toBe('/data/vault')
    })
})
