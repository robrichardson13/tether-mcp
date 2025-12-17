/**
 * Tests for create_directory tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createDirectoryInVault } from '../../mcp/tools/create_directory.js'
import { createTestVault, createTestFile, createMockVaultManager, createTestSymlink, type TestVault } from '../setup.js'

describe('createDirectoryInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should create a simple directory', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await createDirectoryInVault(mockManager as any, {
            path: 'new-folder',
        })

        expect(result.success).toBe(true)
        expect(result.path).toBe('new-folder')

        // Verify directory exists
        const stats = await stat(join(vault.path, 'new-folder'))
        expect(stats.isDirectory()).toBe(true)
    })

    it('should create nested directories (mkdir -p behavior)', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await createDirectoryInVault(mockManager as any, {
            path: 'deep/nested/path/structure',
        })

        expect(result.success).toBe(true)
        expect(result.path).toBe('deep/nested/path/structure')

        // Verify all directories exist
        const stats = await stat(join(vault.path, 'deep/nested/path/structure'))
        expect(stats.isDirectory()).toBe(true)
    })

    it('should succeed silently if directory already exists (idempotent)', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create directory first
        await createDirectoryInVault(mockManager as any, {
            path: 'existing-dir',
        })

        // Try to create it again - should succeed without error
        const result = await createDirectoryInVault(mockManager as any, {
            path: 'existing-dir',
        })

        expect(result.success).toBe(true)
        expect(result.path).toBe('existing-dir')
    })

    it('should succeed if nested path partially exists', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create parent first
        await createDirectoryInVault(mockManager as any, {
            path: 'parent-exists',
        })

        // Create nested child
        const result = await createDirectoryInVault(mockManager as any, {
            path: 'parent-exists/child/grandchild',
        })

        expect(result.success).toBe(true)

        // Verify
        const stats = await stat(join(vault.path, 'parent-exists/child/grandchild'))
        expect(stats.isDirectory()).toBe(true)
    })

    it('should reject path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            createDirectoryInVault(mockManager as any, {
                path: '../outside-vault',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should reject path traversal in nested paths', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            createDirectoryInVault(mockManager as any, {
                path: 'valid/../../../outside',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should throw error if path exists as a file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create a file first
        await createTestFile(vault.path, 'file-not-dir.md', 'This is a file')

        await expect(
            createDirectoryInVault(mockManager as any, {
                path: 'file-not-dir.md',
            }),
        ).rejects.toThrow('Path exists but is not a directory')
    })

    it('should handle git commit failure', async () => {
        const failingManager = {
            path: vault.path,
            commitAndPush: async () => ({
                success: false,
                sha: '',
                error: 'Git push failed',
            }),
        }

        await expect(
            createDirectoryInVault(failingManager as any, {
                path: 'git-fail-dir',
            }),
        ).rejects.toThrow('Git push failed')
    })

    describe('symlink security', () => {
        it('should block creating directory via symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink directory pointing outside vault
            await createTestSymlink(vault.path, 'symlink-to-outside', '/tmp')

            await expect(
                createDirectoryInVault(mockManager as any, {
                    path: 'symlink-to-outside/new-subdir',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')
        })
    })
})
