/**
 * Tests for delete_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { deleteFileFromVault } from '../../mcp/tools/delete_file.js'
import {
    createTestVault,
    createTestFile,
    createMockVaultManager,
    createTestSymlink,
    createOutsideFile,
    type TestVault,
} from '../setup.js'

describe('deleteFileFromVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should delete an existing file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create a file to delete
        await createTestFile(vault.path, 'to-delete.md', 'Content to delete')

        // Verify file exists (access resolves without error if file exists)
        await access(join(vault.path, 'to-delete.md'))

        const result = await deleteFileFromVault(mockManager as any, {
            file_path: 'to-delete.md',
        })

        expect(result.success).toBe(true)
        // Response should NOT include storage-specific details like sha
        expect(result).not.toHaveProperty('sha')

        // Verify file was deleted
        await expect(access(join(vault.path, 'to-delete.md'))).rejects.toThrow()
    })

    it('should delete a file in a nested directory', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create a nested file to delete
        await createTestFile(vault.path, 'nested/deep/path/file.md', 'Nested content')

        const result = await deleteFileFromVault(mockManager as any, {
            file_path: 'nested/deep/path/file.md',
        })

        expect(result.success).toBe(true)

        // Verify file was deleted
        await expect(access(join(vault.path, 'nested/deep/path/file.md'))).rejects.toThrow()
    })

    it('should throw error for non-existent file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            deleteFileFromVault(mockManager as any, {
                file_path: 'does-not-exist.md',
            }),
        ).rejects.toThrow('File not found')
    })

    it('should reject path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            deleteFileFromVault(mockManager as any, {
                file_path: '../outside.md',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should reject deleting directories', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create a directory with a file in it
        await createTestFile(vault.path, 'my-folder/file.md', 'content')

        await expect(
            deleteFileFromVault(mockManager as any, {
                file_path: 'my-folder',
            }),
        ).rejects.toThrow('Path is a directory')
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

        // Create a file to delete
        await createTestFile(vault.path, 'git-fail-test.md', 'Content')

        await expect(
            deleteFileFromVault(failingManager as any, {
                file_path: 'git-fail-test.md',
            }),
        ).rejects.toThrow('Git push failed')
    })

    describe('symlink security', () => {
        let outsideFile: { path: string; cleanup: () => Promise<void> }

        beforeAll(async () => {
            outsideFile = await createOutsideFile('SECRET_DATA_SHOULD_NOT_BE_DELETABLE')
        })

        afterAll(async () => {
            await outsideFile.cleanup()
        })

        it('should block deleting via symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink inside vault pointing to file outside
            await createTestSymlink(vault.path, 'delete-escape-link.md', outsideFile.path)

            await expect(
                deleteFileFromVault(mockManager as any, {
                    file_path: 'delete-escape-link.md',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')

            // Verify outside file still exists (access resolves without error if file exists)
            await access(outsideFile.path)
        })
    })
})
