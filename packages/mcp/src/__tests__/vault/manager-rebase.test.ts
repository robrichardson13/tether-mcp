/**
 * Tests for VaultManager rebase recovery functionality
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VaultManager } from '../../vault/manager.js'
import * as git from '../../vault/git.js'

describe('VaultManager rebase recovery', () => {
    let tempDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'vault-manager-rebase-test-'))
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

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
