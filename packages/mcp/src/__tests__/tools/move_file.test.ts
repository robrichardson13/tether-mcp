/**
 * Tests for move_file tool
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { access, readFile, rm, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { moveFileInVault } from '../../mcp/tools/move_file.js'
import {
    createTestVault,
    createTestFile,
    createMockVaultManager,
    createTestSymlink,
    createOutsideFile,
    type TestVault,
} from '../setup.js'

describe('moveFileInVault', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should move a file to a new location', async () => {
        const mockManager = createMockVaultManager(vault.path)

        // Create source file and destination directory
        await createTestFile(vault.path, 'source.md', 'File content to move')
        await createTestFile(vault.path, 'destination/.gitkeep', '')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'source.md',
            destination_path: 'destination/moved.md',
        })

        expect(result.success).toBe(true)
        expect(result.source_path).toBe('source.md')
        expect(result.destination_path).toBe('destination/moved.md')

        // Verify source no longer exists
        await expect(access(join(vault.path, 'source.md'))).rejects.toThrow()

        // Verify destination exists with correct content
        const content = await readFile(join(vault.path, 'destination/moved.md'), 'utf-8')
        expect(content).toBe('File content to move')
    })

    it('should rename a file in the same directory', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'old-name.md', 'Rename test content')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'old-name.md',
            destination_path: 'new-name.md',
        })

        expect(result.success).toBe(true)

        // Verify old file gone, new file exists
        await expect(access(join(vault.path, 'old-name.md'))).rejects.toThrow()
        const content = await readFile(join(vault.path, 'new-name.md'), 'utf-8')
        expect(content).toBe('Rename test content')
    })

    it('should move a file from nested directory', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'deep/nested/path/file.md', 'Deep file content')
        await createTestFile(vault.path, 'target/.gitkeep', '')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'deep/nested/path/file.md',
            destination_path: 'target/file.md',
        })

        expect(result.success).toBe(true)

        // Verify move succeeded
        await expect(access(join(vault.path, 'deep/nested/path/file.md'))).rejects.toThrow()
        await access(join(vault.path, 'target/file.md'))
    })

    it('should throw error for non-existent source file', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'does-not-exist.md',
                destination_path: 'somewhere.md',
            }),
        ).rejects.toThrow('Source not found')
    })

    it('should throw error if destination file already exists', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'move-source.md', 'Source content')
        await createTestFile(vault.path, 'existing-dest.md', 'Existing content')

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'move-source.md',
                destination_path: 'existing-dest.md',
            }),
        ).rejects.toThrow('Destination already exists')
    })

    it('should throw error if destination directory does not exist', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'source-for-missing-dir.md', 'Content')

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'source-for-missing-dir.md',
                destination_path: 'nonexistent-dir/file.md',
            }),
        ).rejects.toThrow('Destination directory does not exist')
    })

    it('should reject source path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: '../outside.md',
                destination_path: 'inside.md',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should reject destination path traversal attempts', async () => {
        const mockManager = createMockVaultManager(vault.path)

        await createTestFile(vault.path, 'valid-source.md', 'Content')

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'valid-source.md',
                destination_path: '../outside/file.md',
            }),
        ).rejects.toThrow('Path traversal not allowed')
    })

    it('should handle git commit failure', async () => {
        const failingManager = {
            path: vault.path,
            commitMoveAndPush: async () => ({
                success: false,
                sha: '',
                error: 'Git push failed',
            }),
        }

        await createTestFile(vault.path, 'git-fail-move.md', 'Content')
        await createTestFile(vault.path, 'git-fail-dest/.gitkeep', '')

        await expect(
            moveFileInVault(failingManager as any, {
                source_path: 'git-fail-move.md',
                destination_path: 'git-fail-dest/moved.md',
            }),
        ).rejects.toThrow('Git push failed')
    })

    describe('git staging behavior', () => {
        it('should stage both source deletion and destination addition', async () => {
            // Track what paths are staged
            const stagedPaths: string[] = []

            const trackingManager = {
                path: vault.path,
                commitAndPush: async (filePath: string, _message: string) => {
                    stagedPaths.push(filePath)
                    return {
                        success: true,
                        sha: 'abc123',
                        error: undefined,
                    }
                },
                // Add the new method that should be called for moves
                commitMoveAndPush: async (sourcePath: string, destPath: string, _message: string) => {
                    stagedPaths.push(sourcePath, destPath)
                    return {
                        success: true,
                        sha: 'abc123',
                        error: undefined,
                    }
                },
            }

            await createTestFile(vault.path, 'stage-test-source.md', 'Content to move')
            await createTestFile(vault.path, 'stage-test-dest/.gitkeep', '')

            await moveFileInVault(trackingManager as any, {
                source_path: 'stage-test-source.md',
                destination_path: 'stage-test-dest/moved.md',
            })

            // Both source (for deletion) and destination (for addition) should be staged
            expect(stagedPaths).toContain('stage-test-source.md')
            expect(stagedPaths).toContain('stage-test-dest/moved.md')
        })
    })

    describe('directory move', () => {
        it('should move a directory with files to a new location', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create source directory with files
            await createTestFile(vault.path, 'source-dir/file1.md', 'Content 1')
            await createTestFile(vault.path, 'source-dir/file2.md', 'Content 2')
            await createTestFile(vault.path, 'dest-parent/.gitkeep', '')

            const result = await moveFileInVault(mockManager as any, {
                source_path: 'source-dir',
                destination_path: 'dest-parent/moved-dir',
            })

            expect(result.success).toBe(true)
            expect(result.source_path).toBe('source-dir')
            expect(result.destination_path).toBe('dest-parent/moved-dir')

            // Verify source no longer exists
            await expect(access(join(vault.path, 'source-dir'))).rejects.toThrow()

            // Verify destination exists with correct content
            const content1 = await readFile(join(vault.path, 'dest-parent/moved-dir/file1.md'), 'utf-8')
            expect(content1).toBe('Content 1')
            const content2 = await readFile(join(vault.path, 'dest-parent/moved-dir/file2.md'), 'utf-8')
            expect(content2).toBe('Content 2')
        })

        it('should move a directory with nested subdirectories', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create source directory with nested structure
            await createTestFile(vault.path, 'nested-source/level1/level2/deep.md', 'Deep content')
            await createTestFile(vault.path, 'nested-source/root.md', 'Root content')
            await createTestFile(vault.path, 'nested-dest/.gitkeep', '')

            const result = await moveFileInVault(mockManager as any, {
                source_path: 'nested-source',
                destination_path: 'nested-dest/moved',
            })

            expect(result.success).toBe(true)

            // Verify nested structure preserved
            const deepContent = await readFile(join(vault.path, 'nested-dest/moved/level1/level2/deep.md'), 'utf-8')
            expect(deepContent).toBe('Deep content')
            const rootContent = await readFile(join(vault.path, 'nested-dest/moved/root.md'), 'utf-8')
            expect(rootContent).toBe('Root content')
        })

        it('should move an empty directory', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create empty source directory (need at least one file to create the dir)
            await createTestFile(vault.path, 'empty-source/.gitkeep', '')
            // Remove the .gitkeep to make it empty
            await rm(join(vault.path, 'empty-source/.gitkeep'))
            await createTestFile(vault.path, 'empty-dest/.gitkeep', '')

            const result = await moveFileInVault(mockManager as any, {
                source_path: 'empty-source',
                destination_path: 'empty-dest/moved-empty',
            })

            expect(result.success).toBe(true)

            // Verify source no longer exists
            await expect(access(join(vault.path, 'empty-source'))).rejects.toThrow()

            // Verify destination exists and is a directory
            const destStats = await lstat(join(vault.path, 'empty-dest/moved-empty'))
            expect(destStats.isDirectory()).toBe(true)
        })

        it('should rename a directory in the same location', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'old-dir-name/content.md', 'Some content')

            const result = await moveFileInVault(mockManager as any, {
                source_path: 'old-dir-name',
                destination_path: 'new-dir-name',
            })

            expect(result.success).toBe(true)

            // Verify old directory gone, new exists
            await expect(access(join(vault.path, 'old-dir-name'))).rejects.toThrow()
            const content = await readFile(join(vault.path, 'new-dir-name/content.md'), 'utf-8')
            expect(content).toBe('Some content')
        })

        it('should throw error if destination directory already exists', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'dir-to-move/file.md', 'Content')
            await createTestFile(vault.path, 'existing-dir/file.md', 'Other content')

            await expect(
                moveFileInVault(mockManager as any, {
                    source_path: 'dir-to-move',
                    destination_path: 'existing-dir',
                }),
            ).rejects.toThrow('Destination already exists')
        })

        it('should throw error if destination parent does not exist for directory', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'dir-for-missing-parent/file.md', 'Content')

            await expect(
                moveFileInVault(mockManager as any, {
                    source_path: 'dir-for-missing-parent',
                    destination_path: 'nonexistent/moved-dir',
                }),
            ).rejects.toThrow('Destination directory does not exist')
        })

        it('should move directory with mixed content (files + subdirs)', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create mixed content
            await createTestFile(vault.path, 'mixed-source/file1.md', 'File 1')
            await createTestFile(vault.path, 'mixed-source/subdir1/file2.md', 'File 2')
            await createTestFile(vault.path, 'mixed-source/subdir2/nested/file3.md', 'File 3')
            await createTestFile(vault.path, 'mixed-dest/.gitkeep', '')

            const result = await moveFileInVault(mockManager as any, {
                source_path: 'mixed-source',
                destination_path: 'mixed-dest/moved',
            })

            expect(result.success).toBe(true)

            // Verify all content moved
            await expect(access(join(vault.path, 'mixed-source'))).rejects.toThrow()
            expect(await readFile(join(vault.path, 'mixed-dest/moved/file1.md'), 'utf-8')).toBe('File 1')
            expect(await readFile(join(vault.path, 'mixed-dest/moved/subdir1/file2.md'), 'utf-8')).toBe('File 2')
            expect(await readFile(join(vault.path, 'mixed-dest/moved/subdir2/nested/file3.md'), 'utf-8')).toBe('File 3')
        })

        it('should reject symlink directories pointing outside vault', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink directory pointing outside vault
            await createTestSymlink(vault.path, 'symlink-dir-escape', '/tmp')
            await createTestFile(vault.path, 'symlink-dir-dest/.gitkeep', '')

            await expect(
                moveFileInVault(mockManager as any, {
                    source_path: 'symlink-dir-escape',
                    destination_path: 'symlink-dir-dest/moved',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')
        })
    })

    describe('symlink security', () => {
        let outsideFile: { path: string; cleanup: () => Promise<void> }

        beforeAll(async () => {
            outsideFile = await createOutsideFile('SECRET_DATA_SHOULD_NOT_BE_MOVED')
        })

        afterAll(async () => {
            await outsideFile.cleanup()
        })

        it('should block moving via source symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            // Create a symlink inside vault pointing to file outside
            await createTestSymlink(vault.path, 'symlink-source.md', outsideFile.path)
            await createTestFile(vault.path, 'symlink-dest-dir/.gitkeep', '')

            await expect(
                moveFileInVault(mockManager as any, {
                    source_path: 'symlink-source.md',
                    destination_path: 'symlink-dest-dir/file.md',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')

            // Verify outside file still exists
            await access(outsideFile.path)
        })

        it('should block moving to destination via symlink escape', async () => {
            const mockManager = createMockVaultManager(vault.path)

            await createTestFile(vault.path, 'valid-move-source.md', 'Content to move')

            // Create a symlink directory pointing outside vault
            await createTestSymlink(vault.path, 'symlink-dir', '/tmp')

            await expect(
                moveFileInVault(mockManager as any, {
                    source_path: 'valid-move-source.md',
                    destination_path: 'symlink-dir/escaped.md',
                }),
            ).rejects.toThrow('Symlink target outside vault not allowed')
        })
    })
})
