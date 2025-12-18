/**
 * Tests for VaultManager pullIfStale functionality
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VaultManager } from '../../vault/manager.js'
import * as git from '../../vault/git.js'

describe('VaultManager pullIfStale', () => {
    let tempDir: string

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'vault-manager-stale-test-'))
    })

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true })
    })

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
