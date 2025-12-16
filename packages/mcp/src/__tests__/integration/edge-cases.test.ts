/**
 * Edge Case Tests
 *
 * Tests for error paths, boundary conditions, and unusual inputs
 * that aren't covered by the basic unit tests.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'bun:test'
import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createTestVault, createTestFile, createMockVaultManager, type TestVault } from '../setup.js'
import { readFileFromVault, validatePath } from '../../mcp/tools/read_file.js'
import { writeFileToVault } from '../../mcp/tools/write_file.js'
import { editFileInVault } from '../../mcp/tools/edit_file.js'
import { listDirectoryInVault } from '../../mcp/tools/list_directory.js'
import { globInVault } from '../../mcp/tools/glob.js'
import { grepInVault } from '../../mcp/tools/grep.js'

describe('Edge Cases - Path Validation', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should block simple path traversal', () => {
        expect(() => validatePath(vault.path, '../etc/passwd')).toThrow('Path traversal not allowed')
    })

    it('should block nested path traversal', () => {
        expect(() => validatePath(vault.path, 'notes/../../etc/passwd')).toThrow('Path traversal not allowed')
    })

    it('should block path traversal that escapes vault', () => {
        // a/b/c/../../../.. escapes the vault
        expect(() => validatePath(vault.path, 'a/b/c/../../../../etc/passwd')).toThrow('Path traversal not allowed')
    })

    it('should handle empty path', () => {
        // Empty path should resolve to vault root
        const result = validatePath(vault.path, '')
        expect(result).toBe(vault.path)
    })

    it('should handle path with only dots', () => {
        expect(() => validatePath(vault.path, '...')).not.toThrow()
    })

    it('should handle very deep nested paths', () => {
        const deepPath = 'a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q/r/s/t/u/v/w/x/y/z/file.md'
        const result = validatePath(vault.path, deepPath)
        expect(result).toContain('file.md')
    })

    it('should handle paths with unicode characters', () => {
        const unicodePath = 'notes/日本語/ファイル.md'
        const result = validatePath(vault.path, unicodePath)
        expect(result).toContain('ファイル.md')
    })

    it('should handle paths with spaces', () => {
        const spacePath = 'notes/my folder/my file.md'
        const result = validatePath(vault.path, spacePath)
        expect(result).toContain('my file.md')
    })

    it('should handle paths with special characters', () => {
        const specialPath = 'notes/file-with_special.chars (1) [copy].md'
        const result = validatePath(vault.path, specialPath)
        expect(result).toContain('[copy].md')
    })
})

describe('Edge Cases - read_file Offset/Limit', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        // Create a file with 10 lines
        const lines = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n')
        await createTestFile(vault.path, 'lines.md', lines)
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle offset at exactly last line', async () => {
        const result = await readFileFromVault(vault.path, {
            file_path: 'lines.md',
            offset: 10,
        })

        expect(result.content).toContain('Line 10')
        expect(result.content).not.toContain('Line 9')
    })

    it('should handle offset beyond file length', async () => {
        const result = await readFileFromVault(vault.path, {
            file_path: 'lines.md',
            offset: 100,
        })

        // Should return empty or minimal content
        expect(result.content.trim()).toBe('')
    })

    it('should handle limit of 1', async () => {
        const result = await readFileFromVault(vault.path, {
            file_path: 'lines.md',
            limit: 1,
        })

        expect(result.content).toContain('Line 1')
        expect(result.content).not.toContain('Line 2')
        expect(result.truncated).toBe(true)
    })

    it('should handle offset 1 (first line)', async () => {
        const result = await readFileFromVault(vault.path, {
            file_path: 'lines.md',
            offset: 1,
        })

        expect(result.content).toContain('Line 1')
    })

    it('should handle limit larger than file', async () => {
        const result = await readFileFromVault(vault.path, {
            file_path: 'lines.md',
            limit: 1000,
        })

        expect(result.truncated).toBe(false)
        expect(result.content).toContain('Line 10')
    })
})

describe('Edge Cases - write_file', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle writing empty content', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'empty.md',
            content: '',
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'empty.md'), 'utf-8')
        expect(content).toBe('')
    })

    it('should overwrite existing file', async () => {
        await createTestFile(vault.path, 'overwrite.md', 'Original content')
        const mockManager = createMockVaultManager(vault.path)

        await writeFileToVault(mockManager as any, {
            file_path: 'overwrite.md',
            content: 'New content',
        })

        const content = await readFile(join(vault.path, 'overwrite.md'), 'utf-8')
        expect(content).toBe('New content')
    })

    it('should handle unicode content', async () => {
        const mockManager = createMockVaultManager(vault.path)
        const unicodeContent = '你好世界\n🎉 Emoji support\nКириллица\n'

        await writeFileToVault(mockManager as any, {
            file_path: 'unicode.md',
            content: unicodeContent,
        })

        const content = await readFile(join(vault.path, 'unicode.md'), 'utf-8')
        expect(content).toBe(unicodeContent)
    })

    it('should handle large content', async () => {
        const mockManager = createMockVaultManager(vault.path)
        const largeContent = 'x'.repeat(100000) // 100KB

        const result = await writeFileToVault(mockManager as any, {
            file_path: 'large.md',
            content: largeContent,
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'large.md'), 'utf-8')
        expect(content.length).toBe(100000)
    })

    it('should handle content with all newline types', async () => {
        const mockManager = createMockVaultManager(vault.path)
        const mixedNewlines = 'Unix line\nWindows line\r\nOld Mac line\rMixed'

        await writeFileToVault(mockManager as any, {
            file_path: 'newlines.md',
            content: mixedNewlines,
        })

        const content = await readFile(join(vault.path, 'newlines.md'), 'utf-8')
        expect(content).toBe(mixedNewlines)
    })

    it('should propagate git commit failure', async () => {
        const failingManager = {
            path: vault.path,
            commitAndPush: async () => ({
                success: false,
                sha: '',
                error: 'Push rejected: authentication failed',
            }),
        }

        await expect(
            writeFileToVault(failingManager as any, {
                file_path: 'willnotcommit.md',
                content: 'content',
            }),
        ).rejects.toThrow('Push rejected: authentication failed')
    })
})

describe('Edge Cases - edit_file', () => {
    let vault: TestVault

    beforeEach(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle replacing entire file content', async () => {
        await createTestFile(vault.path, 'entire.md', 'Replace me entirely')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as any, {
            file_path: 'entire.md',
            old_string: 'Replace me entirely',
            new_string: 'Completely new content',
        })

        expect(result.success).toBe(true)

        const content = await readFile(join(vault.path, 'entire.md'), 'utf-8')
        expect(content).toBe('Completely new content')
    })

    it('should handle replacing with much larger content', async () => {
        await createTestFile(vault.path, 'grow.md', 'Small')
        const mockManager = createMockVaultManager(vault.path)

        const largeReplacement = 'x'.repeat(10000)
        await editFileInVault(mockManager as any, {
            file_path: 'grow.md',
            old_string: 'Small',
            new_string: largeReplacement,
        })

        const content = await readFile(join(vault.path, 'grow.md'), 'utf-8')
        expect(content).toBe(largeReplacement)
    })

    it('should handle strings with regex special characters', async () => {
        await createTestFile(vault.path, 'regex-chars.md', 'Match: [a-z]+ and $100.00 (test)')
        const mockManager = createMockVaultManager(vault.path)

        await editFileInVault(mockManager as any, {
            file_path: 'regex-chars.md',
            old_string: '[a-z]+ and $100.00',
            new_string: '[0-9]+ and $200.00',
        })

        const content = await readFile(join(vault.path, 'regex-chars.md'), 'utf-8')
        expect(content).toBe('Match: [0-9]+ and $200.00 (test)')
    })

    it('should handle replacement that introduces duplicates', async () => {
        await createTestFile(vault.path, 'dup.md', 'unique string here')
        const mockManager = createMockVaultManager(vault.path)

        // This creates a duplicate "unique" in the output
        await editFileInVault(mockManager as any, {
            file_path: 'dup.md',
            old_string: 'string',
            new_string: 'unique string',
        })

        const content = await readFile(join(vault.path, 'dup.md'), 'utf-8')
        expect(content).toBe('unique unique string here')
    })
})

describe('Edge Cases - list_directory', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle empty directory', async () => {
        await mkdir(join(vault.path, 'empty-dir'), { recursive: true })

        const result = await listDirectoryInVault(vault.path, { path: 'empty-dir' })

        expect(result.entries).toEqual([])
    })

    it('should handle non-existent directory', async () => {
        await expect(listDirectoryInVault(vault.path, { path: 'nonexistent' })).rejects.toThrow()
    })

    it('should skip hidden files by default', async () => {
        await createTestFile(vault.path, 'hidden-test/.hidden', 'hidden content')
        await createTestFile(vault.path, 'hidden-test/visible.md', 'visible content')

        const result = await listDirectoryInVault(vault.path, { path: 'hidden-test' })

        const names = result.entries.map(e => e.name)
        expect(names).toContain('visible.md')
        expect(names).not.toContain('.hidden')
    })

    it('should handle files with no extension', async () => {
        await createTestFile(vault.path, 'noext-test/Makefile', 'content')
        await createTestFile(vault.path, 'noext-test/README', 'content')

        const result = await listDirectoryInVault(vault.path, { path: 'noext-test' })

        const names = result.entries.map(e => e.name)
        expect(names).toContain('Makefile')
        expect(names).toContain('README')
    })
})

describe('Edge Cases - glob', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'glob-test/file.md', 'content')
        await createTestFile(vault.path, 'glob-test/file.txt', 'content')
        await createTestFile(vault.path, 'glob-test/sub/deep.md', 'content')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle pattern with no wildcards', async () => {
        const result = await globInVault(vault.path, { pattern: 'glob-test/file.md' })

        expect(result.files.length).toBe(1)
        expect(result.files[0].path).toContain('file.md')
    })

    it('should handle double-star pattern', async () => {
        const result = await globInVault(vault.path, { pattern: 'glob-test/**/*.md' })

        expect(result.files.length).toBe(2)
    })

    it('should handle brace expansion', async () => {
        const result = await globInVault(vault.path, { pattern: 'glob-test/*.{md,txt}' })

        expect(result.files.length).toBe(2)
    })

    it('should return empty for impossible pattern', async () => {
        const result = await globInVault(vault.path, { pattern: 'glob-test/*.xyz' })

        expect(result.files).toEqual([])
    })

    it('should handle path parameter', async () => {
        const result = await globInVault(vault.path, {
            pattern: '*.md',
            path: 'glob-test',
        })

        expect(result.files.length).toBe(1)
        // Path is relative to vault root, not the search path
        expect(result.files[0].path).toContain('file.md')
    })
})

describe('Edge Cases - grep', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'grep-test/multi.md', 'Line 1 match\nLine 2\nLine 3 match\nLine 4 match')
        await createTestFile(vault.path, 'grep-test/empty.md', '')
        await createTestFile(vault.path, 'grep-test/binary.bin', Buffer.from([0x00, 0x01, 0x02]).toString())
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should find multiple matches in same file', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'match',
            path: 'grep-test',
            output_mode: 'content',
        })

        const multiFileMatches = result.matches.filter(m => m.file.includes('multi.md'))
        expect(multiFileMatches.length).toBe(3)
    })

    it('should handle empty file', async () => {
        const result = await grepInVault(vault.path, {
            pattern: 'anything',
            path: 'grep-test',
            glob: 'empty.md',
        })

        expect(result.matches).toEqual([])
    })

    it('should handle regex special characters in pattern', async () => {
        await createTestFile(vault.path, 'grep-test/special.md', 'Price: $10.00 (USD)\n[link](url)')

        const result = await grepInVault(vault.path, {
            pattern: '\\$10\\.00',
            path: 'grep-test',
            glob: 'special.md',
        })

        expect(result.matches.length).toBe(1)
    })

    it('should handle context lines at file boundaries', async () => {
        await createTestFile(vault.path, 'grep-test/boundary.md', 'Line 1 match\nLine 2\nLine 3')

        const result = await grepInVault(vault.path, {
            pattern: 'match',
            path: 'grep-test',
            glob: 'boundary.md',
            context: 5, // More than available
            output_mode: 'content',
        })

        // 1 match + 2 context lines (Line 2 and Line 3), no context before since match is at line 1
        expect(result.matches.length).toBe(3)
    })

    it('should handle regex with groups', async () => {
        await createTestFile(vault.path, 'grep-test/groups.md', 'Date: 2024-01-15\nDate: 2024-02-20')

        const result = await grepInVault(vault.path, {
            pattern: '\\d{4}-\\d{2}-\\d{2}',
            path: 'grep-test',
            glob: 'groups.md',
            output_mode: 'content',
        })

        expect(result.matches.length).toBe(2)
    })
})

describe('Edge Cases - Git Operations Failure', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle commit failure with no error message', async () => {
        await createTestFile(vault.path, 'noerror.md', 'content')
        const failingManager = {
            path: vault.path,
            commitAndPush: async () => ({
                success: false,
                sha: '',
                error: undefined, // No error message
            }),
        }

        await expect(
            writeFileToVault(failingManager as any, {
                file_path: 'noerror.md',
                content: 'new content',
            }),
        ).rejects.toThrow('Failed to persist changes')
    })

    it('should handle commit success with empty sha', async () => {
        await createTestFile(vault.path, 'emptysha.md', 'content')
        const weirdManager = {
            path: vault.path,
            commitAndPush: async () => ({
                success: true,
                sha: '', // Empty SHA (shouldn't happen but testing edge case)
            }),
        }

        const result = await writeFileToVault(weirdManager as any, {
            file_path: 'emptysha.md',
            content: 'new content',
        })

        expect(result.success).toBe(true)
        // Response should NOT include storage-specific details
        expect(result).not.toHaveProperty('sha')
    })
})

describe('Edge Cases - Concurrent Operations', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should handle concurrent reads to same file', async () => {
        await createTestFile(vault.path, 'concurrent-read.md', 'Content for concurrent reading')

        const reads = await Promise.all([
            readFileFromVault(vault.path, { file_path: 'concurrent-read.md' }),
            readFileFromVault(vault.path, { file_path: 'concurrent-read.md' }),
            readFileFromVault(vault.path, { file_path: 'concurrent-read.md' }),
        ])

        for (const result of reads) {
            expect(result.content).toContain('Content for concurrent reading')
        }
    })

    it('should handle concurrent writes to different files', async () => {
        const mockManager = createMockVaultManager(vault.path)

        const writes = await Promise.all([
            writeFileToVault(mockManager as any, {
                file_path: 'concurrent-1.md',
                content: 'Content 1',
            }),
            writeFileToVault(mockManager as any, {
                file_path: 'concurrent-2.md',
                content: 'Content 2',
            }),
            writeFileToVault(mockManager as any, {
                file_path: 'concurrent-3.md',
                content: 'Content 3',
            }),
        ])

        for (const result of writes) {
            expect(result.success).toBe(true)
        }
    })

    it('should handle concurrent glob searches', async () => {
        await createTestFile(vault.path, 'search/a.md', 'a')
        await createTestFile(vault.path, 'search/b.md', 'b')

        const searches = await Promise.all([
            globInVault(vault.path, { pattern: 'search/*.md' }),
            globInVault(vault.path, { pattern: 'search/*.md' }),
            globInVault(vault.path, { pattern: 'search/*.md' }),
        ])

        for (const result of searches) {
            expect(result.files.length).toBe(2)
        }
    })
})
