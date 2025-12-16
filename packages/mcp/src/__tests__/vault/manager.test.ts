/**
 * Tests for VaultManager
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { $ } from 'bun'
import { VaultManager, createVaultManagerFromEnv } from '../../vault/manager.js'
import * as git from '../../vault/git.js'

/**
 * Helper to set up a git repo with signing disabled and a local bare remote
 */
async function setupTestRepoWithRemote(repoDir: string, remoteDir: string): Promise<void> {
    // Create bare remote repo
    await $`git init --bare ${remoteDir}`.quiet()

    // Create local repo
    await $`git init ${repoDir}`.quiet()
    await $`git -C ${repoDir} config user.email "test@test.com"`.quiet()
    await $`git -C ${repoDir} config user.name "Test User"`.quiet()
    await $`git -C ${repoDir} config commit.gpgsign false`.quiet()
    await $`git -C ${repoDir} config tag.gpgsign false`.quiet()
    await $`git -C ${repoDir} config gpg.program /bin/true`.quiet()

    // Add remote
    await $`git -C ${repoDir} remote add origin ${remoteDir}`.quiet()

    // Create initial commit and push
    await writeFile(join(repoDir, 'README.md'), '# Test Repo\n')
    await $`git -C ${repoDir} add .`.quiet()
    await $`git -C ${repoDir} commit --no-gpg-sign -m "Initial commit"`.quiet()
    await $`git -C ${repoDir} push -u origin HEAD`.quiet()
}

describe('VaultManager', () => {
    let tempDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'vault-manager-test-'))
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

    describe('constructor and path', () => {
        it('should store config and expose path', () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: '/data/vault',
            })

            expect(manager.path).toBe('/data/vault')
        })
    })

    describe('initialize', () => {
        it('should clone repo if directory does not exist', async () => {
            const localPath = join(tempDir, 'new-vault')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath,
            })

            // Mock git operations
            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: true,
                output: 'Cloned',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await manager.initialize()

            expect(cloneSpy).toHaveBeenCalledWith('https://github.com/test/repo', localPath, 'test-token')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })

        it('should pull if repo already exists', async () => {
            // Create the directory to simulate existing repo
            const { mkdir } = await import('node:fs/promises')
            await mkdir(tempDir, { recursive: true })

            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            // Mock git operations
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '', // Clean working tree
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'Already up to date',
            })

            await manager.initialize()

            expect(isRepoSpy).toHaveBeenCalledWith(tempDir)
            expect(statusSpy).toHaveBeenCalledWith(tempDir)
            expect(pullSpy).toHaveBeenCalledWith(tempDir)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should reset dirty working tree before pull', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            // Mock git operations - dirty working tree
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: ' M dirty-file.md', // Dirty working tree
            })
            const resetSpy = spyOn(git, 'resetHard').mockResolvedValue({
                success: true,
                output: 'HEAD is now at abc123',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'Already up to date',
            })

            await manager.initialize()

            expect(statusSpy).toHaveBeenCalledWith(tempDir)
            expect(resetSpy).toHaveBeenCalledWith(tempDir)
            expect(pullSpy).toHaveBeenCalledWith(tempDir)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            statusSpy.mockRestore()
            resetSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should only initialize once', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.initialize()
            await manager.initialize()
            await manager.initialize()

            // Should only be called once due to initialized flag
            expect(pullSpy).toHaveBeenCalledTimes(1)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should throw on clone failure', async () => {
            const localPath = join(tempDir, 'fail-vault')
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath,
            })

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: false,
                output: '',
                error: 'Authentication failed',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            await expect(manager.initialize()).rejects.toThrow('Failed to clone vault')

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
        })

        it("should continue if pull fails (warns but doesn't throw)", async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Network error',
            })

            // Should not throw
            await manager.initialize()

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should clean and reclone if directory exists but is not a git repo', async () => {
            const { existsSync } = await import('node:fs')

            // tempDir already exists from beforeEach (simulates existing non-git directory)
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            // Directory exists, but isRepo returns false (not a valid git repo)
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)

            // Mock clone to simulate real git behavior:
            // - Fails if directory exists (like real git clone)
            // - Succeeds if directory doesn't exist
            const cloneSpy = spyOn(git, 'clone').mockImplementation(async (_url, path, _pat) => {
                if (existsSync(path)) {
                    return {
                        success: false,
                        output: '',
                        error: 'fatal: destination path already exists and is not an empty directory',
                    }
                }
                return { success: true, output: 'Cloned' }
            })

            // Should succeed by cleaning directory first, then cloning
            await manager.initialize()

            expect(cloneSpy).toHaveBeenCalledWith('https://github.com/test/repo', tempDir, 'test-token')

            isRepoSpy.mockRestore()
            cloneSpy.mockRestore()
        })
    })

    describe('pull', () => {
        it('should pull with rebase option', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.pull()

            expect(pullSpy).toHaveBeenCalledWith(tempDir, { rebase: true })

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })
    })

    describe('commitAndPush', () => {
        it('should add, commit, and push', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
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
                success: true,
                output: 'OK',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(true)
            expect(result.sha).toBe('abc123')
            expect(addSpy).toHaveBeenCalledWith(tempDir, 'test.md')
            expect(commitSpy).toHaveBeenCalledWith(tempDir, 'Test commit')
            expect(pushSpy).toHaveBeenCalled()

            addSpy.mockRestore()
            commitSpy.mockRestore()
            pushSpy.mockRestore()
        })

        it('should return error if add fails', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const addSpy = spyOn(git, 'add').mockResolvedValue({
                success: false,
                output: '',
                error: 'File not found',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(false)
            expect(result.error).toContain('Failed to stage file')

            addSpy.mockRestore()
        })

        it('should return error if push fails', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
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
                error: 'Push rejected',
            })

            const result = await manager.commitAndPush('test.md', 'Test commit')

            expect(result.success).toBe(false)
            expect(result.sha).toBe('abc123') // Commit succeeded
            expect(result.error).toContain('failed to push')

            addSpy.mockRestore()
            commitSpy.mockRestore()
            pushSpy.mockRestore()
        })

        // Note: Pull is no longer called before write operations.
        // The pull functionality is only used during initialize() and onSessionConnect().
        // This simplifies the write flow and prevents "unstaged changes" errors
        // when files are written to disk before commitAndPush is called.

        it('should serialize concurrent writes with mutex', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            // Track the order of operations
            const operationOrder: string[] = []

            const addSpy = spyOn(git, 'add').mockImplementation(async (_cwd, filePath) => {
                operationOrder.push(`add-${filePath}-start`)
                await new Promise(r => setTimeout(r, 10))
                operationOrder.push(`add-${filePath}-end`)
                return { success: true, output: '' }
            })
            const commitSpy = spyOn(git, 'commit').mockImplementation(async (_cwd, message) => {
                operationOrder.push(`commit-${message}`)
                return { success: true, sha: 'abc123' }
            })
            const pushSpy = spyOn(git, 'push').mockImplementation(async () => {
                operationOrder.push('push')
                return { success: true, output: 'OK' }
            })

            // Start two concurrent writes
            const [result1, result2] = await Promise.all([
                manager.commitAndPush('file1.md', 'Commit 1'),
                manager.commitAndPush('file2.md', 'Commit 2'),
            ])

            expect(result1.success).toBe(true)
            expect(result2.success).toBe(true)

            // With mutex, operations should be serialized:
            // First write completes fully before second starts
            // The order should be: add-file1-start, add-file1-end, commit-Commit 1, push,
            //                      add-file2-start, add-file2-end, commit-Commit 2, push
            const firstPushIndex = operationOrder.indexOf('push')
            const secondAddStartIndex = operationOrder.indexOf('add-file2.md-start')

            // Second add should start after first push
            expect(secondAddStartIndex).toBeGreaterThan(firstPushIndex)

            addSpy.mockRestore()
            commitSpy.mockRestore()
            pushSpy.mockRestore()
        })
    })

    describe('commitAndPush with real git (integration)', () => {
        let integrationTempDir: string
        let repoDir: string
        let remoteDir: string

        beforeEach(async () => {
            integrationTempDir = await mkdtemp(join(tmpdir(), 'vault-integration-test-'))
            repoDir = join(integrationTempDir, 'repo')
            remoteDir = join(integrationTempDir, 'remote')
            await mkdir(repoDir)
            await setupTestRepoWithRemote(repoDir, remoteDir)
        })

        afterEach(async () => {
            await rm(integrationTempDir, { recursive: true, force: true })
        })

        it('should handle consecutive writes to tracked files', async () => {
            const manager = new VaultManager({
                repoUrl: remoteDir,
                pat: 'unused',
                localPath: repoDir,
            })

            // First write - create a new file and commit
            // This simulates what write_file tool does: write to disk, then commitAndPush
            await writeFile(join(repoDir, 'test.md'), 'initial content')
            const result1 = await manager.commitAndPush('test.md', 'first commit')
            expect(result1.success).toBe(true)
            expect(result1.sha).toBeTruthy()

            // Second write - modify the same tracked file
            // This is where the bug occurs: file is written to disk before commitAndPush,
            // but commitAndPush tries to pull --rebase first, which fails with unstaged changes
            await writeFile(join(repoDir, 'test.md'), 'modified content')
            const result2 = await manager.commitAndPush('test.md', 'second commit')

            // This assertion currently FAILS with:
            // "Failed to pull latest changes: cannot pull with rebase: You have unstaged changes"
            expect(result2.success).toBe(true)
            expect(result2.sha).toBeTruthy()
        })
    })

    describe('onSessionConnect', () => {
        it('should pull latest changes', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.onSessionConnect()

            expect(pullSpy).toHaveBeenCalled()

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })
    })

    describe('pullIfStale', () => {
        it('should pull if never pulled before', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.pullIfStale()

            expect(pullSpy).toHaveBeenCalled()

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should pull if last pull was longer ago than threshold', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            // First pull to set lastPullTime
            await manager.pullIfStale()
            expect(pullSpy).toHaveBeenCalledTimes(1)

            // Simulate time passing by manipulating internal state
            // @ts-expect-error accessing private property for testing
            manager.lastPullTime = Date.now() - 60000 // 60 seconds ago

            // Should pull again since threshold exceeded
            await manager.pullIfStale()
            expect(pullSpy).toHaveBeenCalledTimes(2)

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should NOT pull if last pull was recent', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            // First pull
            await manager.pullIfStale()
            expect(pullSpy).toHaveBeenCalledTimes(1)

            // Immediate second call should NOT pull (within threshold)
            await manager.pullIfStale()
            expect(pullSpy).toHaveBeenCalledTimes(1) // Still 1, not 2

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should update lastPullTime after successful pull', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            const beforePull = Date.now()
            await manager.pullIfStale()
            const afterPull = Date.now()

            // @ts-expect-error accessing private property for testing
            expect(manager.lastPullTime).toBeGreaterThanOrEqual(beforePull)
            // @ts-expect-error accessing private property for testing
            expect(manager.lastPullTime).toBeLessThanOrEqual(afterPull)

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should NOT update lastPullTime if pull fails', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Network error',
            })

            await manager.pullIfStale()

            // lastPullTime should still be 0 since pull failed
            // @ts-expect-error accessing private property for testing
            expect(manager.lastPullTime).toBe(0)

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })
    })

    describe('rebase recovery', () => {
        it('should detect and abort interrupted rebase in initialize()', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(true)
            const rebaseAbortSpy = spyOn(git, 'rebaseAbort').mockResolvedValue({
                success: true,
                output: '',
            })
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'Already up to date',
            })

            await manager.initialize()

            expect(isRebaseInProgressSpy).toHaveBeenCalledWith(tempDir)
            expect(rebaseAbortSpy).toHaveBeenCalledWith(tempDir)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            rebaseAbortSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should fallback to hard reset if rebase abort fails', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(true)
            const rebaseAbortSpy = spyOn(git, 'rebaseAbort').mockResolvedValue({
                success: false,
                output: '',
                error: 'No rebase in progress',
            })
            const resetHardSpy = spyOn(git, 'resetHard').mockResolvedValue({
                success: true,
                output: 'HEAD is now at abc123',
            })
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.initialize()

            expect(rebaseAbortSpy).toHaveBeenCalled()
            expect(resetHardSpy).toHaveBeenCalled()

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            rebaseAbortSpy.mockRestore()
            resetHardSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should recover from interrupted rebase before pull()', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(true)
            const rebaseAbortSpy = spyOn(git, 'rebaseAbort').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.pull()

            expect(isRebaseInProgressSpy).toHaveBeenCalled()
            expect(rebaseAbortSpy).toHaveBeenCalled()
            expect(pullSpy).toHaveBeenCalled()

            isRebaseInProgressSpy.mockRestore()
            rebaseAbortSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should not call rebaseAbort if no rebase in progress', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const rebaseAbortSpy = spyOn(git, 'rebaseAbort')
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: true,
                output: 'OK',
            })

            await manager.pull()

            expect(isRebaseInProgressSpy).toHaveBeenCalled()
            expect(rebaseAbortSpy).not.toHaveBeenCalled()

            isRebaseInProgressSpy.mockRestore()
            rebaseAbortSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should retry pull after "Cannot rebase onto multiple branches" error', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            let pullCallCount = 0
            const pullSpy = spyOn(git, 'pull').mockImplementation(async () => {
                pullCallCount++
                if (pullCallCount === 1) {
                    return {
                        success: false,
                        output: '',
                        error: 'fatal: Cannot rebase onto multiple branches.',
                    }
                }
                return { success: true, output: 'OK' }
            })
            const rebaseAbortSpy = spyOn(git, 'rebaseAbort').mockResolvedValue({
                success: true,
                output: '',
            })
            const resetHardSpy = spyOn(git, 'resetHard').mockResolvedValue({
                success: true,
                output: 'HEAD is now at abc123',
            })

            const result = await manager.pull()

            expect(result.success).toBe(true)
            expect(pullSpy).toHaveBeenCalledTimes(2)
            expect(rebaseAbortSpy).toHaveBeenCalled()
            expect(resetHardSpy).toHaveBeenCalled()

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
            rebaseAbortSpy.mockRestore()
            resetHardSpy.mockRestore()
        })
    })
})

describe('createVaultManagerFromEnv', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('should create manager from env vars', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        process.env.GITHUB_PAT = 'test-token'
        process.env.VAULT_PATH = '/custom/vault'

        const manager = createVaultManagerFromEnv()

        expect(manager.path).toBe('/custom/vault')
    })

    it('should use default vault path', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        process.env.GITHUB_PAT = 'test-token'
        delete process.env.VAULT_PATH

        const manager = createVaultManagerFromEnv()

        expect(manager.path).toBe('/data/vault')
    })

    it('should throw if GITHUB_REPO_URL is missing', () => {
        delete process.env.GITHUB_REPO_URL
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createVaultManagerFromEnv()).toThrow('GITHUB_REPO_URL environment variable is required')
    })

    it('should throw if GITHUB_PAT is missing', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/test/repo'
        delete process.env.GITHUB_PAT

        expect(() => createVaultManagerFromEnv()).toThrow('GITHUB_PAT environment variable is required')
    })
})
