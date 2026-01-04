/**
 * Tests for copy_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { copyFileInVault } from '../../mcp/tools/copy_file.js'
import {
    createTestVault,
    createTestFile,
    createMockVaultManager,
    createTestSymlink,
    createOutsideFile,
    type TestVault,
} from '../setup.js'

describe('copyFileInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should copy a file to a new location', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create source file and destination directory
        await createTestFile(vault.path, 'copy-source.md', 'File content to copy')
        await createTestFile(vault.path, 'copy-destination/.gitkeep', '')

        const result = await copyFileInVault(mockManager as any, {
            source_path: 'copy-source.md',
            destination_path: 'copy-destination/copied.md',
        })

        expect(result.success).toBe(true)
        expect(result.source_path).toBe('copy-source.md')
        expect(result.destination_path).toBe('copy-destination/copied.md')

        // Verify source still exists (key difference from move)
        await access(join(vault.path, 'copy-source.md'))
        const sourceContent = await readFile(join(vault.path, 'copy-source.md'), 'utf-8')
        expect(sourceContent).toBe('File content to copy')

        // Verify destination exists with correct content
        const destContent = await readFile(join(vault.path, 'copy-destination/copied.md'), 'utf-8')
        expect(destContent).toBe('File content to copy')
    })

    it('should copy a file to the same directory with different name', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'original-file.md', 'Original content')

        const result = await copyFileInVault(mockManager as any, {
            source_path: 'original-file.md',
            destination_path: 'copied-file.md',
        })

        expect(result.success).toBe(true)

        // Verify both files exist with same content
        const originalContent = await readFile(join(vault.path, 'original-file.md'), 'utf-8')
        const copiedContent = await readFile(join(vault.path, 'copied-file.md'), 'utf-8')
        expect(originalContent).toBe('Original content')
        expect(copiedContent).toBe('Original content')
    })

    it('should copy a file from nested directory', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'deep/nested/path/source-file.md', 'Deep file content')
        await createTestFile(vault.path, 'copy-target/.gitkeep', '')

        const result = await copyFileInVault(mockManager as any, {
            source_path: 'deep/nested/path/source-file.md',
            destination_path: 'copy-target/file.md',
        })

        expect(result.success).toBe(true)

        // Verify both source and destination exist
        await access(join(vault.path, 'deep/nested/path/source-file.md'))
        await access(join(vault.path, 'copy-target/file.md'))
    })

    it('should throw error for non-existent source file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            copyFileInVault(mockManager as any, {
                source_path: 'non-existent.md',
                destination_path: 'destination.md',
            }),
        ).rejects.toThrow('Source not found')
    })

    it('should throw error if destination file already exists', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'copy-from.md', 'Source content')
        await createTestFile(vault.path, 'existing-copy-dest.md', 'Existing content')

        await expect(
            copyFileInVault(mockManager as any, {
                source_path: 'copy-from.md',
                destination_path: 'existing-copy-dest.md',
            }),
        ).rejects.toThrow('Destination already exists')
    })

    it('should throw error if destination directory does not exist', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'source-for-copy.md', 'Content')

        await expect(
            copyFileInVault(mockManager as any, {
                source_path: 'source-for-copy.md',
                destination_path: 'nonexistent-dir/file.md',
            }),
        ).rejects.toThrow('Destination directory does not exist')
    })

    it('should reject source path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            copyFileInVault(mockManager as any, {
                source_path: '../outside.md',
                destination_path: 'inside.md',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should reject destination path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'valid-copy-source.md', 'Content')

        await expect(
            copyFileInVault(mockManager as any, {
                source_path: 'valid-copy-source.md',
                destination_path: '../outside/file.md',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should handle git commit failure', async () => {
        const failingManager = {
            path: vault.path,
            persist: async () => ({
                success: false,
                error: 'Git push failed',
            }),
        }

        await createTestFile(vault.path, 'git-fail-copy.md', 'Content')
        await createTestFile(vault.path, 'git-fail-copy-dest/.gitkeep', '')

        await expect(
            copyFileInVault(failingManager as any, {
                source_path: 'git-fail-copy.md',
                destination_path: 'git-fail-copy-dest/copied.md',
            }),
        ).rejects.toThrow('Git push failed')
    })

    describe('directory copy', () => {
        it('should copy a directory with files to a new location', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create source directory with files
            await createTestFile(vault.path, 'copy-source-dir/file1.md', 'Content 1')
            await createTestFile(vault.path, 'copy-source-dir/file2.md', 'Content 2')
            await createTestFile(vault.path, 'copy-dest-parent/.gitkeep', '')

            const result = await copyFileInVault(mockManager as any, {
                source_path: 'copy-source-dir',
                destination_path: 'copy-dest-parent/copied-dir',
            })

            expect(result.success).toBe(true)
            expect(result.source_path).toBe('copy-source-dir')
            expect(result.destination_path).toBe('copy-dest-parent/copied-dir')

            // Verify source still exists (key difference from move)
            await access(join(vault.path, 'copy-source-dir'))
            expect(await readFile(join(vault.path, 'copy-source-dir/file1.md'), 'utf-8')).toBe('Content 1')
            expect(await readFile(join(vault.path, 'copy-source-dir/file2.md'), 'utf-8')).toBe('Content 2')

            // Verify destination exists with correct content
            expect(await readFile(join(vault.path, 'copy-dest-parent/copied-dir/file1.md'), 'utf-8')).toBe('Content 1')
            expect(await readFile(join(vault.path, 'copy-dest-parent/copied-dir/file2.md'), 'utf-8')).toBe('Content 2')
        })

        it('should copy a directory with nested subdirectories', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create source directory with nested structure
            await createTestFile(vault.path, 'nested-copy-source/level1/level2/deep.md', 'Deep content')
            await createTestFile(vault.path, 'nested-copy-source/root.md', 'Root content')
            await createTestFile(vault.path, 'nested-copy-dest/.gitkeep', '')

            const result = await copyFileInVault(mockManager as any, {
                source_path: 'nested-copy-source',
                destination_path: 'nested-copy-dest/copied',
            })

            expect(result.success).toBe(true)

            // Verify source still exists with original structure
            expect(await readFile(join(vault.path, 'nested-copy-source/level1/level2/deep.md'), 'utf-8')).toBe(
                'Deep content',
            )
            expect(await readFile(join(vault.path, 'nested-copy-source/root.md'), 'utf-8')).toBe('Root content')

            // Verify nested structure copied
            expect(await readFile(join(vault.path, 'nested-copy-dest/copied/level1/level2/deep.md'), 'utf-8')).toBe(
                'Deep content',
            )
            expect(await readFile(join(vault.path, 'nested-copy-dest/copied/root.md'), 'utf-8')).toBe('Root content')
        })

        it('should copy a directory to the same parent with different name', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'old-copy-dir-name/content.md', 'Some content')

            const result = await copyFileInVault(mockManager as any, {
                source_path: 'old-copy-dir-name',
                destination_path: 'new-copy-dir-name',
            })

            expect(result.success).toBe(true)

            // Verify both directories exist with same content
            expect(await readFile(join(vault.path, 'old-copy-dir-name/content.md'), 'utf-8')).toBe('Some content')
            expect(await readFile(join(vault.path, 'new-copy-dir-name/content.md'), 'utf-8')).toBe('Some content')
        })

        it('should throw error if destination directory already exists', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'dir-to-copy/file.md', 'Content')
            await createTestFile(vault.path, 'existing-copy-dir/file.md', 'Other content')

            await expect(
                copyFileInVault(mockManager as any, {
                    source_path: 'dir-to-copy',
                    destination_path: 'existing-copy-dir',
                }),
            ).rejects.toThrow('Destination already exists')
        })

        it('should throw error if destination parent does not exist for directory', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'dir-for-copy-missing-parent/file.md', 'Content')

            await expect(
                copyFileInVault(mockManager as any, {
                    source_path: 'dir-for-copy-missing-parent',
                    destination_path: 'nonexistent-copy/copied-dir',
                }),
            ).rejects.toThrow('Destination directory does not exist')
        })

        it('should copy directory with mixed content (files + subdirs)', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create mixed content
            await createTestFile(vault.path, 'mixed-copy-source/file1.md', 'File 1')
            await createTestFile(vault.path, 'mixed-copy-source/subdir1/file2.md', 'File 2')
            await createTestFile(vault.path, 'mixed-copy-source/subdir2/nested/file3.md', 'File 3')
            await createTestFile(vault.path, 'mixed-copy-dest/.gitkeep', '')

            const result = await copyFileInVault(mockManager as any, {
                source_path: 'mixed-copy-source',
                destination_path: 'mixed-copy-dest/copied',
            })

            expect(result.success).toBe(true)

            // Verify source still exists
            await access(join(vault.path, 'mixed-copy-source'))
            expect(await readFile(join(vault.path, 'mixed-copy-source/file1.md'), 'utf-8')).toBe('File 1')

            // Verify all content copied
            expect(await readFile(join(vault.path, 'mixed-copy-dest/copied/file1.md'), 'utf-8')).toBe('File 1')
            expect(await readFile(join(vault.path, 'mixed-copy-dest/copied/subdir1/file2.md'), 'utf-8')).toBe('File 2')
            expect(await readFile(join(vault.path, 'mixed-copy-dest/copied/subdir2/nested/file3.md'), 'utf-8')).toBe(
                'File 3',
            )
        })

        it('should reject symlink directories pointing outside vault', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink directory pointing outside vault
            await createTestSymlink(vault.path, 'symlink-copy-dir-escape', '/tmp')
            await createTestFile(vault.path, 'symlink-copy-dir-dest/.gitkeep', '')

            await expect(
                copyFileInVault(mockManager as any, {
                    source_path: 'symlink-copy-dir-escape',
                    destination_path: 'symlink-copy-dir-dest/copied',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')
        })
    })

    describe('symlink security', () => {
        let outsideFile: { path: string; cleanup: () => Promise<void> }

        beforeAll(async () => {
            outsideFile = await createOutsideFile('SECRET_DATA_SHOULD_NOT_BE_COPIED')
        })

        afterAll(async () => {
            await outsideFile.cleanup()
        })

        it('should block copying via source symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink inside vault pointing to file outside
            await createTestSymlink(vault.path, 'symlink-copy-source.md', outsideFile.path)
            await createTestFile(vault.path, 'symlink-copy-dest-dir/.gitkeep', '')

            await expect(
                copyFileInVault(mockManager as any, {
                    source_path: 'symlink-copy-source.md',
                    destination_path: 'symlink-copy-dest-dir/file.md',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')

            // Verify outside file still exists unchanged
            await access(outsideFile.path)
        })

        it('should block copying to destination via symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'valid-copy-source-for-symlink.md', 'Content to copy')

            // Create a symlink directory pointing outside vault
            await createTestSymlink(vault.path, 'symlink-copy-dir', '/tmp')

            await expect(
                copyFileInVault(mockManager as any, {
                    source_path: 'valid-copy-source-for-symlink.md',
                    destination_path: 'symlink-copy-dir/escaped.md',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')
        })
    })
})
