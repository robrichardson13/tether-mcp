/**
 * Tests for edit_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { editFileInVault } from '../../mcp/tools/edit_file.js'
import { createTestVault, createTestFile, createMockVaultManager, type TestVault } from '../setup.js'

describe('editFileInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should replace a single occurrence', async () => {
        await createTestFile(vault.path, 'single.md', 'Hello, World!')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'single.md',
            old_string: 'World',
            new_string: 'Universe',
        })

        expect(result.success).toBe(true)
        expect(result.replacements).toBe(1)
        // Response should NOT include storage-specific details like sha
        expect(result).not.toHaveProperty('sha')

        const content = await readFile(join(vault.path, 'single.md'), 'utf-8')
        expect(content).toBe('Hello, Universe!')
    })

    it('should fail when string not found', async () => {
        await createTestFile(vault.path, 'notfound.md', 'Hello, World!')
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            editFileInVault(mockManager as any, {
                file_path: 'notfound.md',
                old_string: 'NotHere',
                new_string: 'Replacement',
            }),
        ).rejects.toThrow('String not found in file')
    })

    it('should fail when multiple matches and replace_all is false', async () => {
        await createTestFile(vault.path, 'multiple.md', 'foo bar foo baz foo')
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            editFileInVault(mockManager as any, {
                file_path: 'multiple.md',
                old_string: 'foo',
                new_string: 'qux',
            }),
        ).rejects.toThrow('Found 3 occurrences')
    })

    it('should replace all occurrences when replace_all is true', async () => {
        await createTestFile(vault.path, 'replaceall.md', 'foo bar foo baz foo')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'replaceall.md',
            old_string: 'foo',
            new_string: 'qux',
            replace_all: true,
        })

        expect(result.success).toBe(true)
        expect(result.replacements).toBe(3)

        const content = await readFile(join(vault.path, 'replaceall.md'), 'utf-8')
        expect(content).toBe('qux bar qux baz qux')
    })

    it('should fail when old_string equals new_string', async () => {
        await createTestFile(vault.path, 'same.md', 'Hello, World!')
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            editFileInVault(mockManager as any, {
                file_path: 'same.md',
                old_string: 'World',
                new_string: 'World',
            }),
        ).rejects.toThrow('old_string and new_string must be different')
    })

    it('should fail for non-existent file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            editFileInVault(mockManager as any, {
                file_path: 'nonexistent.md',
                old_string: 'foo',
                new_string: 'bar',
            }),
        ).rejects.toThrow('File not found')
    })

    it('should handle multiline replacements', async () => {
        await createTestFile(vault.path, 'multiline.md', 'Line 1\nLine 2\nLine 3\n')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'multiline.md',
            old_string: 'Line 2\nLine 3',
            new_string: 'New Line 2\nNew Line 3\nNew Line 4',
        })

        expect(result.success).toBe(true)
        expect(result.replacements).toBe(1)

        const content = await readFile(join(vault.path, 'multiline.md'), 'utf-8')
        expect(content).toBe('Line 1\nNew Line 2\nNew Line 3\nNew Line 4\n')
    })

    it('should handle replacement with empty string', async () => {
        await createTestFile(vault.path, 'remove.md', 'Hello, World!')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'remove.md',
            old_string: ', World',
            new_string: '',
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'remove.md'), 'utf-8')
        expect(content).toBe('Hello!')
    })

    it('should handle special regex characters in old_string', async () => {
        await createTestFile(vault.path, 'regex.md', 'Price: $100.00 (USD)')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'regex.md',
            old_string: '$100.00',
            new_string: '$200.00',
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'regex.md'), 'utf-8')
        expect(content).toBe('Price: $200.00 (USD)')
    })

    it('should reject path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            editFileInVault(mockManager as any, {
                file_path: '../etc/passwd',
                old_string: 'root',
                new_string: 'hacked',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should handle git commit failure', async () => {
        await createTestFile(vault.path, 'gitfail.md', 'Hello, World!')
        const failingManager = {
            path: vault.path,
            commitAndPush: async () => ({
                success: false,
                sha: '',
                error: 'Commit failed',
            }),
        }

        await expect(
            editFileInVault(failingManager as any, {
                file_path: 'gitfail.md',
                old_string: 'World',
                new_string: 'Universe',
            }),
        ).rejects.toThrow('Commit failed')
    })

    it('should truncate long strings in error messages', async () => {
        await createTestFile(vault.path, 'truncate.md', 'Short content')
        const mockManager = createMockVaultManager(vault.path)

        const longString = 'x'.repeat(100)

        try {
            await editFileInVault(mockManager as any, {
                file_path: 'truncate.md',
                old_string: longString,
                new_string: 'replacement',
            })
            expect(true).toBe(false) // Should not reach here
        } catch (error) {
            const message = (error as Error).message
            expect(message).toContain('...')
            expect(message.length).toBeLessThan(150)
        }
    })
})
