/**
 * Tests for read_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { readFileFromVault, validatePath } from '../../mcp/tools/read_file.js'
import { createTestVault, createTestFile, type TestVault } from '../setup.js'

describe('validatePath', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should allow valid relative paths', () => {
        const result = validatePath(vault.path, 'notes/test.md')
        expect(result).toContain(vault.path)
        expect(result).toContain('notes/test.md')
    })

    it('should allow nested paths', () => {
        const result = validatePath(vault.path, 'notes/daily/2024/01/01.md')
        expect(result).toContain(vault.path)
    })

    it('should block path traversal with ../', () => {
        expect(() => validatePath(vault.path, '../etc/passwd')).toThrow('Path traversal not allowed')
    })

    it('should block deep path traversal', () => {
        expect(() => validatePath(vault.path, 'notes/../../../etc/passwd')).toThrow('Path traversal not allowed')
    })

    it('should allow paths starting with ./', () => {
        const result = validatePath(vault.path, './notes/test.md')
        expect(result).toContain(vault.path)
    })
})

describe('readFileFromVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should read a simple file', async () => {
        await createTestFile(vault.path, 'test.md', 'Line 1\nLine 2\nLine 3\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'test.md',
        })

        expect(result.total_lines).toBe(4) // Includes trailing newline
        expect(result.truncated).toBe(false)
        expect(result.content).toContain('Line 1')
        expect(result.content).toContain('Line 2')
        expect(result.content).toContain('Line 3')
    })

    it('should format with line numbers', async () => {
        await createTestFile(vault.path, 'numbered.md', 'First\nSecond\nThird\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'numbered.md',
        })

        // Line numbers should be present in the output
        expect(result.content).toMatch(/\s+1\t/)
        expect(result.content).toMatch(/\s+2\t/)
        expect(result.content).toMatch(/\s+3\t/)
    })

    it('should handle offset parameter', async () => {
        await createTestFile(vault.path, 'offset-test.md', 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'offset-test.md',
            offset: 3,
        })

        expect(result.content).toContain('Line 3')
        expect(result.content).toContain('Line 4')
        expect(result.content).toContain('Line 5')
        expect(result.content).not.toContain('Line 1')
        expect(result.content).not.toContain('Line 2')
    })

    it('should handle limit parameter', async () => {
        await createTestFile(vault.path, 'limit-test.md', 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'limit-test.md',
            limit: 2,
        })

        expect(result.content).toContain('Line 1')
        expect(result.content).toContain('Line 2')
        expect(result.content).not.toContain('Line 3')
        expect(result.truncated).toBe(true)
    })

    it('should handle offset and limit together', async () => {
        await createTestFile(vault.path, 'both-test.md', 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'both-test.md',
            offset: 2,
            limit: 2,
        })

        expect(result.content).toContain('Line 2')
        expect(result.content).toContain('Line 3')
        expect(result.content).not.toContain('Line 1')
        expect(result.content).not.toContain('Line 4')
        expect(result.truncated).toBe(true)
    })

    it('should throw error for non-existent file', async () => {
        await expect(
            readFileFromVault(vault.path, {
                file_path: 'does-not-exist.md',
            }),
        ).rejects.toThrow('File not found')
    })

    it('should throw error for directory path', async () => {
        await createTestFile(vault.path, 'subdir/file.md', 'content')

        await expect(
            readFileFromVault(vault.path, {
                file_path: 'subdir',
            }),
        ).rejects.toThrow('Path is a directory')
    })

    it('should truncate long lines', async () => {
        const longLine = 'x'.repeat(3000)
        await createTestFile(vault.path, 'long-line.md', longLine)

        const result = await readFileFromVault(vault.path, {
            file_path: 'long-line.md',
        })

        // Should be truncated at 2000 chars + "..."
        expect(result.content).toContain('...')
        expect(result.content.length).toBeLessThan(longLine.length + 20)
    })

    it('should handle empty files', async () => {
        await createTestFile(vault.path, 'empty.md', '')

        const result = await readFileFromVault(vault.path, {
            file_path: 'empty.md',
        })

        expect(result.total_lines).toBe(1) // Empty string split gives [""]
        expect(result.truncated).toBe(false)
    })

    it('should include metadata in response', async () => {
        await createTestFile(vault.path, 'metadata-test.md', 'Line 1\nLine 2\nLine 3\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'metadata-test.md',
        })

        expect(result.metadata).toBeDefined()
        expect(result.metadata.chars).toBeGreaterThan(0)
        expect(result.metadata.estimated_tokens).toBeGreaterThan(0)
        expect(result.metadata.truncated).toBe(false)
        expect(result.metadata.total_available).toBeGreaterThan(0)
    })

    it('should truncate by max_chars parameter', async () => {
        // Create a file with enough content to test char limit
        const lines = Array(100).fill('This is a test line with some content').join('\n')
        await createTestFile(vault.path, 'char-limit-test.md', lines)

        const result = await readFileFromVault(vault.path, {
            file_path: 'char-limit-test.md',
            max_chars: 500,
        })

        expect(result.content.length).toBeLessThanOrEqual(600) // Some buffer for line numbers
        expect(result.truncated).toBe(true)
        expect(result.metadata.truncated).toBe(true)
        expect(result.metadata.suggestion).toBeDefined()
        expect(result.metadata.suggestion).toContain('offset=')
    })

    it('should provide suggestion when truncated by lines', async () => {
        const lines = Array(10).fill('Test line').join('\n')
        await createTestFile(vault.path, 'line-truncate-test.md', lines)

        const result = await readFileFromVault(vault.path, {
            file_path: 'line-truncate-test.md',
            limit: 3,
        })

        expect(result.truncated).toBe(true)
        expect(result.metadata.suggestion).toBeDefined()
        expect(result.metadata.suggestion).toContain('offset=')
    })

    it('should handle files in nested directories', async () => {
        await createTestFile(vault.path, 'a/b/c/deep.md', 'Deep content\n')

        const result = await readFileFromVault(vault.path, {
            file_path: 'a/b/c/deep.md',
        })

        expect(result.content).toContain('Deep content')
    })
})
