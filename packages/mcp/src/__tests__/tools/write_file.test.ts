/**
 * Tests for write_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileToVault } from '../../mcp/tools/write_file.js'
import { createTestVault, createMockVaultManager, type TestVault } from '../setup.js'

describe('writeFileToVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should create a new file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'new-file.md',
            content: 'Hello, World!',
        })

        expect(result.success).toBe(true)
        // Response should NOT include storage-specific details like sha
        expect(result).not.toHaveProperty('sha')

        // Verify file was created
        const content = await readFile(join(vault.path, 'new-file.md'), 'utf-8')
        expect(content).toBe('Hello, World!')
    })

    it('should overwrite an existing file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create initial file
        await writeFileToVault(mockManager as any, {
            file_path: 'overwrite-test.md',
            content: 'Original content',
        })

        // Overwrite it
        const result = await writeFileToVault(mockManager as any, {
            file_path: 'overwrite-test.md',
            content: 'New content',
        })

        expect(result.success).toBe(true)

        // Verify content was replaced
        const content = await readFile(join(vault.path, 'overwrite-test.md'), 'utf-8')
        expect(content).toBe('New content')
    })

    it('should create parent directories if needed', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'deep/nested/path/file.md',
            content: 'Nested content',
        })

        expect(result.success).toBe(true)

        // Verify file was created in nested path
        const content = await readFile(join(vault.path, 'deep/nested/path/file.md'), 'utf-8')
        expect(content).toBe('Nested content')
    })

    it('should handle empty content', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'empty-file.md',
            content: '',
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'empty-file.md'), 'utf-8')
        expect(content).toBe('')
    })

    it('should handle special characters in content', async () => {
        const mockManager = createMockVaultManager(vault.path)
        const specialContent = 'Unicode: 你好 🎉\nTabs:\t\tHere\nNewlines:\n\n\n'

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'special.md',
            content: specialContent,
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'special.md'), 'utf-8')
        expect(content).toBe(specialContent)
    })

    it('should reject path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            writeFileToVault(mockManager as any, {
                file_path: '../outside.md',
                content: 'malicious content',
            }),
        ).rejects.toThrow('Path traversal not allowed')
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
            writeFileToVault(failingManager as any, {
                file_path: 'will-fail.md',
                content: 'content',
            }),
        ).rejects.toThrow('Git push failed')
    })
})
