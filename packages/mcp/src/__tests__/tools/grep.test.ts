/**
 * Tests for grep tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { grepInVault } from '../../mcp/tools/grep.js'
import { parseInlineFlags } from '../../mcp/tools/grep-utils.js'
import { createTestVault, createTestFile, type TestVault } from '../setup.js'
import type { GrepContentMatch, GrepFileMatch, GrepCountMatch } from '../../mcp/types.js'

describe('parseInlineFlags', () => {
    it('should return original pattern when no inline flags', () => {
        const result = parseInlineFlags('hello')
        expect(result.pattern).toBe('hello')
        expect(result.caseInsensitive).toBe(false)
        expect(result.multiline).toBe(false)
    })

    it('should parse (?i) case insensitive flag', () => {
        const result = parseInlineFlags('(?i)anthropic')
        expect(result.pattern).toBe('anthropic')
        expect(result.caseInsensitive).toBe(true)
        expect(result.multiline).toBe(false)
    })

    it('should parse (?s) dotall flag as multiline', () => {
        const result = parseInlineFlags('(?s)start.*end')
        expect(result.pattern).toBe('start.*end')
        expect(result.caseInsensitive).toBe(false)
        expect(result.multiline).toBe(true)
    })

    it('should parse (?m) multiline flag', () => {
        const result = parseInlineFlags('(?m)^line')
        expect(result.pattern).toBe('^line')
        expect(result.caseInsensitive).toBe(false)
        expect(result.multiline).toBe(true)
    })

    it('should parse combined flags (?im)', () => {
        const result = parseInlineFlags('(?im)pattern')
        expect(result.pattern).toBe('pattern')
        expect(result.caseInsensitive).toBe(true)
        expect(result.multiline).toBe(true)
    })

    it('should parse combined flags in any order (?si)', () => {
        const result = parseInlineFlags('(?si)pattern')
        expect(result.pattern).toBe('pattern')
        expect(result.caseInsensitive).toBe(true)
        expect(result.multiline).toBe(true)
    })

    it('should preserve regex with parentheses after flags', () => {
        const result = parseInlineFlags('(?i)(foo|bar)')
        expect(result.pattern).toBe('(foo|bar)')
        expect(result.caseInsensitive).toBe(true)
    })

    it('should not match inline flags in the middle of pattern', () => {
        const result = parseInlineFlags('before(?i)after')
        expect(result.pattern).toBe('before(?i)after')
        expect(result.caseInsensitive).toBe(false)
    })

    it('should handle empty pattern after flags', () => {
        const result = parseInlineFlags('(?i)')
        expect(result.pattern).toBe('')
        expect(result.caseInsensitive).toBe(true)
    })
})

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

    describe('output_mode: files_with_matches (default)', () => {
        it('should return only file paths by default', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
            })

            expect(result.output_mode).toBe('files_with_matches')
            expect(result.matches.length).toBeGreaterThan(0)

            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => 'file' in m && !('line_number' in m))).toBe(true)
        })

        it('should find matches with simple pattern', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.some(m => m.file === 'notes/note1.md')).toBe(true)
            expect(matches.some(m => m.file === 'code/example.ts')).toBe(true)
        })
    })

    describe('output_mode: content', () => {
        it('should return content with line numbers', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'keyword',
                output_mode: 'content',
            })

            expect(result.output_mode).toBe('content')
            const matches = result.matches as GrepContentMatch[]
            const match = matches.find(m => m.file === 'notes/note1.md')
            expect(match).toBeDefined()
            expect(match!.line_number).toBe(3) // Line 3 contains "keyword"
            expect(match!.content).toContain('keyword')
        })

        it('should include context lines before and after', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'keyword',
                output_mode: 'content',
                context: 1,
            })

            const matches = result.matches as GrepContentMatch[]
            const fileMatches = matches.filter(m => m.file === 'notes/note1.md')

            // Should have context before (line 2), match (line 3), and context after (line 4)
            expect(fileMatches.length).toBe(3)

            const matchLine = fileMatches.find(m => !m.is_context)
            expect(matchLine).toBeDefined()
            expect(matchLine!.line_number).toBe(3)

            const contextLines = fileMatches.filter(m => m.is_context)
            expect(contextLines.length).toBe(2)
        })

        it('should support context_before only', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'keyword',
                output_mode: 'content',
                context_before: 1,
            })

            const matches = result.matches as GrepContentMatch[]
            const fileMatches = matches.filter(m => m.file === 'notes/note1.md')

            // Should have context before (line 2) and match (line 3)
            expect(fileMatches.length).toBe(2)
            const contextLines = fileMatches.filter(m => m.is_context)
            expect(contextLines.length).toBe(1)
            expect(contextLines[0].line_number).toBe(2)
        })

        it('should support context_after only', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'keyword',
                output_mode: 'content',
                context_after: 1,
            })

            const matches = result.matches as GrepContentMatch[]
            const fileMatches = matches.filter(m => m.file === 'notes/note1.md')

            // Should have match (line 3) and context after (line 4)
            expect(fileMatches.length).toBe(2)
            const contextLines = fileMatches.filter(m => m.is_context)
            expect(contextLines.length).toBe(1)
            expect(contextLines[0].line_number).toBe(4)
        })
    })

    describe('output_mode: count', () => {
        it('should return match counts per file', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'count',
            })

            expect(result.output_mode).toBe('count')
            const matches = result.matches as GrepCountMatch[]

            expect(matches.some(m => m.file === 'code/example.ts')).toBe(true)
            const tsMatch = matches.find(m => m.file === 'code/example.ts')
            expect(tsMatch!.count).toBe(2) // "hello" appears on 2 lines
        })

        it('should count matching lines not occurrences (like ripgrep -c)', async () => {
            // example.ts has "hello" twice on different lines, so count is 2
            // This matches ripgrep behavior: counts lines with matches, not total occurrences
            await createTestFile(vault.path, 'count-test.txt', 'hello hello hello\nsingle hello\n')

            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'count',
                glob: 'count-test.txt',
            })

            const matches = result.matches as GrepCountMatch[]
            const match = matches.find(m => m.file === 'count-test.txt')
            expect(match).toBeDefined()
            // 2 lines match, even though "hello" appears 4 times total
            expect(match!.count).toBe(2)
        })
    })

    describe('case sensitivity', () => {
        it('should be case sensitive by default', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Should match lowercase "hello" but not "HELLO"
            expect(matches.some(m => m.file === 'notes/note1.md')).toBe(true)
        })

        it('should support case insensitive search', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                case_insensitive: true,
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Should match both "hello" and "HELLO"
            expect(matches.some(m => m.file === 'notes/note1.md')).toBe(true)
            expect(matches.some(m => m.file === 'notes/note2.md')).toBe(true)
        })

        it('should support (?i) inline flag for case insensitive search', async () => {
            const result = await grepInVault(vault.path, {
                pattern: '(?i)hello',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Should match both "hello" and "HELLO" via inline flag
            expect(matches.some(m => m.file === 'notes/note1.md')).toBe(true)
            expect(matches.some(m => m.file === 'notes/note2.md')).toBe(true)
        })

        it('should combine (?i) inline flag with explicit case_insensitive', async () => {
            // Even with case_insensitive: false, (?i) should enable it
            const result = await grepInVault(vault.path, {
                pattern: '(?i)hello',
                case_insensitive: false,
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Inline flag should still enable case insensitive
            expect(matches.some(m => m.file === 'notes/note2.md')).toBe(true)
        })
    })

    describe('glob parameter', () => {
        it('should filter by glob pattern', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                glob: '**/*.md',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => m.file.endsWith('.md'))).toBe(true)
        })

        it('should make glob patterns recursive by default', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                glob: '*.md', // Should now match recursively like Claude Code
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Should find nested files with just *.md (converted to **/*.md internally)
            expect(matches.some(m => m.file.includes('/'))).toBe(true)
        })
    })

    describe('type parameter', () => {
        it('should filter by file type', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                type: 'ts',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => m.file.endsWith('.ts'))).toBe(true)
        })

        it('should support md file type', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'Note',
                type: 'md',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.length).toBeGreaterThan(0)
            expect(matches.every(m => m.file.endsWith('.md'))).toBe(true)
        })

        it('should ignore unknown file type and search all files', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                type: 'unknowntype',
                output_mode: 'files_with_matches',
            })

            // Unknown type falls back to searching all files
            const matches = result.matches as GrepFileMatch[]
            expect(matches.length).toBeGreaterThan(0)
        })

        it('should prefer glob over type when both specified', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                glob: '**/*.ts', // Only TypeScript files
                type: 'md', // Would match markdown if used
                output_mode: 'files_with_matches',
            })

            // glob should take precedence
            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => m.file.endsWith('.ts'))).toBe(true)
            expect(matches.some(m => m.file.endsWith('.md'))).toBe(false)
        })
    })

    describe('regex patterns', () => {
        it('should support regex patterns', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'First|Second',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.some(m => m.file === 'notes/note1.md')).toBe(true)
            expect(matches.some(m => m.file === 'notes/note2.md')).toBe(true)
        })

        it('should reject invalid regex', async () => {
            await expect(
                grepInVault(vault.path, {
                    pattern: '[invalid',
                }),
            ).rejects.toThrow('Invalid regex pattern')
        })
    })

    describe('multiline mode', () => {
        it('should support multiline pattern matching', async () => {
            // Create a file with multiline content
            await createTestFile(vault.path, 'multiline.txt', 'start\nmiddle\nend')

            const result = await grepInVault(vault.path, {
                pattern: 'start.*middle',
                multiline: true,
                output_mode: 'content',
                glob: 'multiline.txt',
            })

            expect(result.matches.length).toBeGreaterThan(0)
        })
    })

    describe('head_limit', () => {
        it('should limit results with head_limit', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                head_limit: 10,
                output_mode: 'content',
            })

            expect(result.matches.length).toBeLessThanOrEqual(10)
            expect(result.truncated).toBe(true)
        })

        it('should use default limit when head_limit is 0', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                head_limit: 0,
                output_mode: 'content',
            })

            // head_limit: 0 should fall back to default (100)
            expect(result.matches.length).toBeLessThanOrEqual(100)
            expect(result.truncated).toBe(true)
        })
    })

    describe('truncation', () => {
        it('should truncate results at default limit', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                output_mode: 'content',
            })

            // Default head_limit is 100
            expect(result.matches.length).toBeLessThanOrEqual(100)
            expect(result.truncated).toBe(true)
        })

        it('should not truncate when under limit', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'First Note',
                output_mode: 'files_with_matches',
            })

            expect(result.truncated).toBe(false)
        })
    })

    describe('path parameter', () => {
        it('should search from base path', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                path: 'code',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => m.file.startsWith('code/'))).toBe(true)
        })

        it('should search a specific file when path is a file', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                path: 'code/example.ts',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.length).toBe(1)
            expect(matches[0].file).toBe('code/example.ts')
        })

        it('should return content matches when path is a specific file', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                path: 'code/example.ts',
                output_mode: 'content',
            })

            const matches = result.matches as GrepContentMatch[]
            expect(matches.length).toBe(2) // "hello" appears on 2 lines
            expect(matches.every(m => m.file === 'code/example.ts')).toBe(true)
        })

        it('should return no matches when searching non-matching file', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                path: 'notes/note3.md', // note3.md has no 'hello'
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.length).toBe(0)
        })

        it('should reject path traversal', async () => {
            await expect(
                grepInVault(vault.path, {
                    pattern: 'hello',
                    path: '../',
                }),
            ).rejects.toThrow('Path traversal not allowed')
        })
    })

    describe('edge cases', () => {
        it('should include hidden files by default', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'secret',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            // Should find .hidden/secret.md (matches Claude Code behavior)
            expect(matches.some(m => m.file.includes('.hidden/'))).toBe(true)
        })

        it('should return relative file paths', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'files_with_matches',
            })

            const matches = result.matches as GrepFileMatch[]
            expect(matches.every(m => !m.file.startsWith('/'))).toBe(true)
        })

        it('should handle no matches gracefully', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'xyznonexistent123',
                output_mode: 'files_with_matches',
            })

            expect(result.matches).toEqual([])
            expect(result.truncated).toBe(false)
        })
    })

    describe('metadata', () => {
        it('should include metadata in response', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'hello',
                output_mode: 'files_with_matches',
            })

            expect(result.metadata).toBeDefined()
            expect(result.metadata.chars).toBeGreaterThanOrEqual(0)
            expect(result.metadata.estimated_tokens).toBeGreaterThanOrEqual(0)
            expect(result.metadata.truncated).toBe(result.truncated)
        })

        it('should report total_matches when truncated', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                output_mode: 'content',
                head_limit: 5,
            })

            expect(result.truncated).toBe(true)
            expect(result.total_matches).toBeDefined()
            expect(result.total_matches).toBeGreaterThan(result.matches.length)
        })

        it('should include suggestion when truncated', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                output_mode: 'files_with_matches',
                head_limit: 1,
            })

            expect(result.truncated).toBe(true)
            expect(result.metadata.suggestion).toBeDefined()
            expect(result.metadata.suggestion).toContain('Narrow your search')
        })
    })

    describe('max_chars parameter', () => {
        it('should truncate by max_chars in content mode', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'match',
                output_mode: 'content',
                max_chars: 500,
            })

            expect(result.metadata.chars).toBeLessThanOrEqual(600) // Some buffer
            expect(result.truncated).toBe(true)
        })

        it('should truncate by max_chars in files_with_matches mode', async () => {
            // Create many files that match
            for (let i = 0; i < 50; i++) {
                await createTestFile(vault.path, `max-chars-test/file${i}.txt`, 'match content')
            }

            const result = await grepInVault(vault.path, {
                pattern: 'match',
                output_mode: 'files_with_matches',
                path: 'max-chars-test',
                max_chars: 200,
            })

            expect(result.metadata.chars).toBeLessThanOrEqual(300) // Some buffer
        })
    })
})
