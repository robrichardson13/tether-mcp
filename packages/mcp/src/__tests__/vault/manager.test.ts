/**
 * Tests for VaultManager
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VaultManager, createVaultManagerFromEnv } from '../../vault/manager.js'
import * as git from '../../vault/git.js'
import { setupTestRepoWithRemote } from './test-utils.js'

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

            const cloneSpy = spyOn(git, 'clone').mockResolvedValue({
                success: true,
                output: 'Cloned',
            })
            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
                success: true,
                output: '',
            })

            await manager.initialize()

            expect(cloneSpy).toHaveBeenCalledWith('https://github.com/test/repo', localPath, 'test-token')
            expect(configureUserSpy).toHaveBeenCalledWith(localPath)

            cloneSpy.mockRestore()
            isRepoSpy.mockRestore()
            configureUserSpy.mockRestore()
        })

        it('should pull if repo already exists', async () => {
            const { mkdir } = await import('node:fs/promises')
            await mkdir(tempDir, { recursive: true })

            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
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

            expect(isRepoSpy).toHaveBeenCalledWith(tempDir)
            expect(configureUserSpy).toHaveBeenCalledWith(tempDir)
            expect(statusSpy).toHaveBeenCalledWith(tempDir)
            expect(pullSpy).toHaveBeenCalledWith(tempDir)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            configureUserSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should reset dirty working tree before pull', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(true)
            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
                success: true,
                output: '',
            })
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: ' M dirty-file.md',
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
            configureUserSpy.mockRestore()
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
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
                success: true,
                output: '',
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
            await manager.initialize()
            await manager.initialize()

            expect(pullSpy).toHaveBeenCalledTimes(1)

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            configureUserSpy.mockRestore()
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
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
                success: true,
                output: '',
            })
            const statusSpy = spyOn(git, 'status').mockResolvedValue({
                success: true,
                output: '',
            })
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Network error',
            })

            await manager.initialize()

            isRepoSpy.mockRestore()
            isRebaseInProgressSpy.mockRestore()
            configureUserSpy.mockRestore()
            statusSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should clean and reclone if directory exists but is not a git repo', async () => {
            const { existsSync } = await import('node:fs')

            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRepoSpy = spyOn(git, 'isRepo').mockResolvedValue(false)
            const configureUserSpy = spyOn(git, 'configureUser').mockResolvedValue({
                success: true,
                output: '',
            })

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

            await manager.initialize()

            expect(cloneSpy).toHaveBeenCalledWith('https://github.com/test/repo', tempDir, 'test-token')

            isRepoSpy.mockRestore()
            configureUserSpy.mockRestore()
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

        it('should retry on transient errors with exponential backoff', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            let callCount = 0
            const pullSpy = spyOn(git, 'pull').mockImplementation(async () => {
                callCount++
                if (callCount < 3) {
                    return {
                        success: false,
                        output: '',
                        error: 'Resource temporarily unavailable',
                    }
                }
                return { success: true, output: 'OK' }
            })

            const result = await manager.pull()

            expect(result.success).toBe(true)
            expect(pullSpy).toHaveBeenCalledTimes(3)

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should not retry on non-transient errors', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'Authentication failed',
            })

            const result = await manager.pull()

            expect(result.success).toBe(false)
            expect(result.error).toBe('Authentication failed')
            expect(pullSpy).toHaveBeenCalledTimes(1)

            isRebaseInProgressSpy.mockRestore()
            pullSpy.mockRestore()
        })

        it('should fail after max retry attempts', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

            const isRebaseInProgressSpy = spyOn(git, 'isRebaseInProgress').mockResolvedValue(false)
            const pullSpy = spyOn(git, 'pull').mockResolvedValue({
                success: false,
                output: '',
                error: 'cannot fork: Resource temporarily unavailable',
            })

            const result = await manager.pull()

            expect(result.success).toBe(false)
            expect(result.error).toContain('cannot fork')
            // Should have tried 3 times (MAX_RETRY_ATTEMPTS)
            expect(pullSpy).toHaveBeenCalledTimes(3)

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
            expect(result.sha).toBe('abc123')
            expect(result.error).toContain('failed to push')

            addSpy.mockRestore()
            commitSpy.mockRestore()
            pushSpy.mockRestore()
        })

        it('should serialize concurrent writes with mutex', async () => {
            const manager = new VaultManager({
                repoUrl: 'https://github.com/test/repo',
                pat: 'test-token',
                localPath: tempDir,
            })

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

            const [result1, result2] = await Promise.all([
                manager.commitAndPush('file1.md', 'Commit 1'),
                manager.commitAndPush('file2.md', 'Commit 2'),
            ])

            expect(result1.success).toBe(true)
            expect(result2.success).toBe(true)

            const firstPushIndex = operationOrder.indexOf('push')
            const secondAddStartIndex = operationOrder.indexOf('add-file2.md-start')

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

            await writeFile(join(repoDir, 'test.md'), 'initial content')
            const result1 = await manager.commitAndPush('test.md', 'first commit')
            expect(result1.success).toBe(true)
            expect(result1.sha).toBeTruthy()

            await writeFile(join(repoDir, 'test.md'), 'modified content')
            const result2 = await manager.commitAndPush('test.md', 'second commit')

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
