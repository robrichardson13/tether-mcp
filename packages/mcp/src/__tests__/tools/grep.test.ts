/**
 * Tests for grep tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { grepInVault } from '../../mcp/tools/grep.js'
import { createTestVault, createTestFile, type TestVault } from '../setup.js'

describe('grepInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()

        // Create test files with searchable content
        await createTestFile(
            vault.path,
            'notes/note1.md',
            '# First Note\n\nThis contains the keyword hello.\nAnother line here.\n',
        )
        await createTestFile(vault.path, 'notes/note2.md', '# Second Note\n\nHELLO in uppercase.\nMore content.\n')
        await createTestFile(vault.path, 'notes/note3.md', '# Third Note\n\nNo matches here.\nJust some text.\n')
        await createTestFile(vault.path, 'code/example.ts', 'function hello() {\n  console.log("hello world");\n}\n')
        await createTestFile(vault.path, 'data/large.txt', Array(200).fill('This line contains match').join('\n'))
        await createTestFile(vault.path, '.hidden/secret.md', 'hello secret')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should find matches with simple pattern', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
        })

        expect(result.matches.length).toBeGreaterThan(0)
        expect(result.matches.some(m => m.file === 'notes/note1.md')).toBe(true)
        expect(result.matches.some(m => m.file === 'code/example.ts')).toBe(true)
    })

    it('should respect case sensitivity by default', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
        })

        // Should match lowercase "hello" but not "HELLO"
        const hasLowercase = result.matches.some(m => m.file === 'notes/note1.md')
        expect(hasLowercase).toBe(true)
    })

    it('should support case insensitive search', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
            ignore_case: true,
        })

        // Should match both "hello" and "HELLO"
        expect(result.matches.some(m => m.file === 'notes/note1.md')).toBe(true)
        expect(result.matches.some(m => m.file === 'notes/note2.md')).toBe(true)
    })

    it('should filter by file pattern', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
            include: '**/*.md',
        })

        // Should only match markdown files
        expect(result.matches.every(m => m.file.endsWith('.md'))).toBe(true)
    })

    it('should include line numbers', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'keyword',
        })

        const match = result.matches.find(m => m.file === 'notes/note1.md')
        expect(match).toBeDefined()
        expect(match!.line_number).toBe(3) // Line 3 contains "keyword"
    })

    it('should include context lines', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'keyword',
            context_lines: 1,
        })

        const match = result.matches.find(m => m.file === 'notes/note1.md')
        expect(match).toBeDefined()
        // Content should include lines before and after
        expect(match!.content.split('\n').length).toBeGreaterThan(1)
    })

    it('should support regex patterns', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'First|Second',
        })

        expect(result.matches.some(m => m.file === 'notes/note1.md')).toBe(true)
        expect(result.matches.some(m => m.file === 'notes/note2.md')).toBe(true)
    })

    it('should reject invalid regex', async () => {
        await expect(
            grepInVault(vault.path, {
                pattern: '[invalid',
            }),
        ).rejects.toThrow('Invalid regex pattern')
    })

    it('should truncate results at max limit', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'match',
        })

        // MAX_MATCHES is 100
        expect(result.matches.length).toBeLessThanOrEqual(100)
        expect(result.truncated).toBe(true)
    })

    it('should search from base path', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
            path: 'code',
        })

        // Should only find matches in code directory
        expect(result.matches.every(m => m.file.startsWith('code/'))).toBe(true)
    })

    it('should exclude hidden files', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'secret',
        })

        // Should not find the hidden file
        expect(result.matches.length).toBe(0)
    })

    it('should return relative file paths', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'hello',
        })

        // All paths should be relative
        expect(result.matches.every(m => !m.file.startsWith('/'))).toBe(true)
    })

    it('should not truncate when under limit', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'First Note',
        })

        expect(result.truncated).toBe(false)
    })

    it('should reject path traversal in base path', async () => {
        await expect(
            grepInVault(vault.path, {
                pattern: 'hello',
                path: '../',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should handle no matches gracefully', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'xyznonexistent123',
        })

        expect(result.matches).toEqual([])
        expect(result.truncated).toBe(false)
    })
})
