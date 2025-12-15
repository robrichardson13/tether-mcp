/**
 * Tests for list_directory tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { listDirectoryInVault } from '../../mcp/tools/list_directory.js'
import { createTestVault, createTestFile, type TestVault } from '../setup.js'

describe('listDirectoryInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()

        // Create test structure
        await createTestFile(vault.path, 'file1.md', 'content 1')
        await createTestFile(vault.path, 'file2.md', 'content 2')
        await createTestFile(vault.path, 'subdir/file3.md', 'content 3')
        await createTestFile(vault.path, 'subdir/file4.md', 'content 4')
        await createTestFile(vault.path, 'subdir/nested/file5.md', 'content 5')
        await createTestFile(vault.path, '.hidden/secret.md', 'hidden content')
        await createTestFile(vault.path, '.gitignore', 'node_modules')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should list root directory files', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        // Should have directories first, then files
        const names = result.entries.map(e => e.name)
        expect(names).toContain('subdir')
        expect(names).toContain('file1.md')
        expect(names).toContain('file2.md')
    })

    it('should exclude hidden files and directories', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        const names = result.entries.map(e => e.name)
        expect(names).not.toContain('.hidden')
        expect(names).not.toContain('.gitignore')
    })

    it('should sort directories before files', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        const firstDir = result.entries.findIndex(e => e.type === 'directory')
        const firstFile = result.entries.findIndex(e => e.type === 'file')

        if (firstDir >= 0 && firstFile >= 0) {
            expect(firstDir).toBeLessThan(firstFile)
        }
    })

    it('should sort alphabetically within type', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        const files = result.entries.filter(e => e.type === 'file')
        for (let i = 0; i < files.length - 1; i++) {
            expect(files[i].name.localeCompare(files[i + 1].name)).toBeLessThanOrEqual(0)
        }
    })

    it('should list subdirectory contents', async () => {
        const result = await listDirectoryInVault(vault.path, {
            path: 'subdir',
        })

        const names = result.entries.map(e => e.name)
        expect(names).toContain('nested')
        expect(names).toContain('file3.md')
        expect(names).toContain('file4.md')
    })

    it('should list recursively when specified', async () => {
        const result = await listDirectoryInVault(vault.path, {
            recursive: true,
        })

        const paths = result.entries.map(e => e.path)
        expect(paths).toContain('subdir')
        expect(paths).toContain('subdir/nested')
        expect(paths).toContain('subdir/nested/file5.md')
        expect(paths).toContain('file1.md')
    })

    it('should include file metadata', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        const file = result.entries.find(e => e.name === 'file1.md')
        expect(file).toBeDefined()
        expect(file!.type).toBe('file')
        expect(file!.size).toBeGreaterThan(0)
        expect(file!.modified_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('should include directory metadata', async () => {
        const result = await listDirectoryInVault(vault.path, {})

        const dir = result.entries.find(e => e.name === 'subdir')
        expect(dir).toBeDefined()
        expect(dir!.type).toBe('directory')
        expect(dir!.modified_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
        expect(dir!.size).toBeUndefined()
    })

    it('should use relative paths', async () => {
        const result = await listDirectoryInVault(vault.path, {
            path: 'subdir',
            recursive: true,
        })

        const paths = result.entries.map(e => e.path)
        expect(paths).toContain('subdir/nested')
        expect(paths).toContain('subdir/nested/file5.md')
        // Paths should be relative to vault root, not absolute
        expect(paths.every(p => !p.startsWith('/'))).toBe(true)
    })

    it('should reject path traversal attempts', async () => {
        await expect(
            listDirectoryInVault(vault.path, {
                path: '../',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should handle empty directories', async () => {
        await createTestFile(vault.path, 'emptydir/.gitkeep', '')

        const result = await listDirectoryInVault(vault.path, {
            path: 'emptydir',
        })

        // Only hidden files, which are filtered out
        expect(result.entries.length).toBe(0)
    })
})
