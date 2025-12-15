/**
 * Security tests for symlink escape attacks
 *
 * These tests verify that symlinks pointing outside the vault
 * are properly detected and blocked to prevent path traversal attacks.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { readFileFromVault, validatePathWithSymlinks } from '../../mcp/tools/read_file.js'
import { globInVault } from '../../mcp/tools/glob.js'
import { grepInVault } from '../../mcp/tools/grep.js'
import { createTestVault, createTestFile, createTestSymlink, createOutsideFile, type TestVault } from '../setup.js'

describe('Symlink Security', () => {
    let vault: TestVault
    let outsideFile: { path: string; cleanup: () => Promise<void> }

    beforeAll(async () => {
        vault = await createTestVault()
        // Create a file outside the vault with sensitive content
        outsideFile = await createOutsideFile('SECRET_DATA_SHOULD_NOT_BE_READABLE')
        // Create a normal file inside vault
        await createTestFile(vault.path, 'normal.md', 'Normal vault content')
    })

    afterAll(async () => {
        await vault.cleanup()
        await outsideFile.cleanup()
    })

    describe('validatePathWithSymlinks', () => {
        it('should allow reading regular files', async () => {
            const path = await validatePathWithSymlinks(vault.path, 'normal.md')
            expect(path).toContain(vault.path)
        })

        it('should block symlinks pointing outside vault', async () => {
            // Create a symlink inside vault pointing to file outside
            await createTestSymlink(vault.path, 'escape-link.md', outsideFile.path)

            await expect(validatePathWithSymlinks(vault.path, 'escape-link.md')).rejects.toThrow(
                'Symlink target outside vault not allowed',
            )
        })

        it('should allow symlinks pointing inside vault', async () => {
            // Create an internal file
            await createTestFile(vault.path, 'target.md', 'Target content')
            // Create a symlink to it
            await createTestSymlink(vault.path, 'internal-link.md', `${vault.path}/target.md`)

            // This should work - symlink points inside vault
            const path = await validatePathWithSymlinks(vault.path, 'internal-link.md')
            expect(path).toContain(vault.path)
        })

        it('should allow non-existent paths (for write operations)', async () => {
            // Non-existent paths should pass validation (file will be created)
            const path = await validatePathWithSymlinks(vault.path, 'new-file.md')
            expect(path).toContain(vault.path)
        })
    })

    describe('read_file with symlinks', () => {
        it('should block reading via symlink escape', async () => {
            await createTestSymlink(vault.path, 'read-escape.md', outsideFile.path)

            await expect(readFileFromVault(vault.path, { file_path: 'read-escape.md' })).rejects.toThrow(
                'Symlink target outside vault not allowed',
            )
        })

        it('should block nested symlink escapes', async () => {
            // Create a directory symlink pointing outside
            await createTestSymlink(vault.path, 'nested/escape', outsideFile.path.replace('/secret.txt', ''))

            await expect(readFileFromVault(vault.path, { file_path: 'nested/escape/secret.txt' })).rejects.toThrow()
        })
    })

    describe('glob with symlinks', () => {
        it('should not include symlinks pointing outside in results', async () => {
            // Create multiple files
            await createTestFile(vault.path, 'glob-test/file1.md', 'File 1')
            await createTestFile(vault.path, 'glob-test/file2.md', 'File 2')
            // Create a symlink escape
            await createTestSymlink(vault.path, 'glob-test/escape.md', outsideFile.path)

            const result = await globInVault(vault.path, { pattern: 'glob-test/*.md' })

            // Should find the real files but not the escape symlink
            const paths = result.files.map(f => f.path)
            expect(paths).toContain('glob-test/file1.md')
            expect(paths).toContain('glob-test/file2.md')
            expect(paths).not.toContain('glob-test/escape.md')
        })
    })

    describe('grep with symlinks', () => {
        it('should not search through symlinks pointing outside', async () => {
            // Create a file with searchable content
            await createTestFile(vault.path, 'grep-test/safe.md', 'FINDME_SAFE')
            // Create a symlink to outside file with different content
            await createTestSymlink(vault.path, 'grep-test/escape.md', outsideFile.path)

            const result = await grepInVault(vault.path, {
                pattern: 'SECRET_DATA',
                path: 'grep-test',
            })

            // Should NOT find the secret data from outside file
            expect(result.matches).toHaveLength(0)
        })

        it('should find content in safe files', async () => {
            const result = await grepInVault(vault.path, {
                pattern: 'FINDME_SAFE',
                path: 'grep-test',
            })

            expect(result.matches.length).toBeGreaterThan(0)
            expect(result.matches[0].file).toBe('grep-test/safe.md')
        })
    })
})
