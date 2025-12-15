/**
 * Tests for glob tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { globInVault } from '../../mcp/tools/glob.js'
import { createTestVault, createTestFile, type TestVault } from '../setup.js'

describe('globInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()

        // Create test structure with some delay to get different mtimes
        await createTestFile(vault.path, 'README.md', '# README')
        await createTestFile(vault.path, 'notes/note1.md', 'Note 1')
        await createTestFile(vault.path, 'notes/note2.md', 'Note 2')
        await createTestFile(vault.path, 'notes/daily/2024-01-01.md', 'Daily 1')
        await createTestFile(vault.path, 'notes/daily/2024-01-02.md', 'Daily 2')
        await createTestFile(vault.path, 'templates/template.md', 'Template')
        await createTestFile(vault.path, 'assets/image.png', 'fake image')
        await createTestFile(vault.path, '.hidden/config.json', '{}')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should match files with simple patterns', async () => {
        const result = await globInVault(vault.path, {
            pattern: '*.md',
        })

        const paths = result.files.map(f => f.path)
        expect(paths).toContain('README.md')
        // Non-recursive, so should not include nested files
    })

    it('should match files with recursive glob pattern', async () => {
        const result = await globInVault(vault.path, {
            pattern: '**/*.md',
        })

        const paths = result.files.map(f => f.path)
        expect(paths).toContain('README.md')
        expect(paths).toContain('notes/note1.md')
        expect(paths).toContain('notes/note2.md')
        expect(paths).toContain('notes/daily/2024-01-01.md')
        expect(paths).toContain('templates/template.md')
    })

    it('should exclude hidden files', async () => {
        const result = await globInVault(vault.path, {
            pattern: '**/*',
        })

        const paths = result.files.map(f => f.path)
        expect(paths).not.toContain('.hidden/config.json')
    })

    it('should work with base path', async () => {
        const result = await globInVault(vault.path, {
            pattern: '*.md',
            path: 'notes',
        })

        const paths = result.files.map(f => f.path)
        expect(paths).toContain('notes/note1.md')
        expect(paths).toContain('notes/note2.md')
        expect(paths).not.toContain('README.md')
    })

    it('should match specific file extensions', async () => {
        const result = await globInVault(vault.path, {
            pattern: '**/*.png',
        })

        expect(result.files.length).toBe(1)
        expect(result.files[0].path).toBe('assets/image.png')
    })

    it('should include file metadata', async () => {
        const result = await globInVault(vault.path, {
            pattern: 'README.md',
        })

        expect(result.files.length).toBe(1)
        expect(result.files[0].path).toBe('README.md')
        expect(result.files[0].size).toBeGreaterThan(0)
        expect(result.files[0].modified_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('should sort by modification time (newest first)', async () => {
        const result = await globInVault(vault.path, {
            pattern: '**/*.md',
        })

        // Files should be sorted by mtime descending
        for (let i = 0; i < result.files.length - 1; i++) {
            const date1 = new Date(result.files[i].modified_at).getTime()
            const date2 = new Date(result.files[i + 1].modified_at).getTime()
            expect(date1).toBeGreaterThanOrEqual(date2)
        }
    })

    it('should match files in subdirectory pattern', async () => {
        const result = await globInVault(vault.path, {
            pattern: 'notes/daily/*.md',
        })

        const paths = result.files.map(f => f.path)
        expect(paths).toContain('notes/daily/2024-01-01.md')
        expect(paths).toContain('notes/daily/2024-01-02.md')
        expect(paths).not.toContain('notes/note1.md')
    })

    it('should reject path traversal in base path', async () => {
        await expect(
            globInVault(vault.path, {
                pattern: '*.md',
                path: '../',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should return empty array when no matches', async () => {
        const result = await globInVault(vault.path, {
            pattern: '*.xyz',
        })

        expect(result.files).toEqual([])
    })

    it('should use relative paths from vault root', async () => {
        const result = await globInVault(vault.path, {
            pattern: '**/*.md',
        })

        // All paths should be relative
        expect(result.files.every(f => !f.path.startsWith('/'))).toBe(true)
    })
})
