/**
 * Test setup utilities
 * Provides helpers for creating temporary test vaults
 */

import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface TestVault {
    path: string
    cleanup: () => Promise<void>
}

/**
 * Create a temporary test vault directory
 */
export async function createTestVault(): Promise<TestVault> {
    const path = await mkdtemp(join(tmpdir(), 'tether-test-'))

    return {
        path,
        cleanup: async () => {
            await rm(path, { recursive: true, force: true })
        },
    }
}

/**
 * Create a file in the test vault
 */
export async function createTestFile(vaultPath: string, filePath: string, content: string): Promise<string> {
    const absolutePath = join(vaultPath, filePath)
    const dir = join(absolutePath, '..')
    await mkdir(dir, { recursive: true })
    await writeFile(absolutePath, content, 'utf-8')
    return absolutePath
}

/**
 * Create a standard test vault with sample files
 */
export async function createPopulatedTestVault(): Promise<TestVault> {
    const vault = await createTestVault()

    // Create a variety of test files
    await createTestFile(vault.path, 'README.md', '# Test Vault\n\nThis is a test vault.\n')
    await createTestFile(vault.path, 'notes/daily/2024-01-01.md', '# Daily Note\n\nSome content here.\n')
    await createTestFile(vault.path, 'notes/daily/2024-01-02.md', '# Another Note\n\nMore content.\n')
    await createTestFile(vault.path, 'notes/projects/project-a.md', '# Project A\n\nProject description.\n')
    await createTestFile(vault.path, 'templates/daily.md', '# {{date}}\n\nTemplate content.\n')
    await createTestFile(vault.path, 'attachments/image.txt', 'placeholder for image\n')

    // Create a hidden file (should be skipped in listings)
    await createTestFile(vault.path, '.obsidian/config.json', '{"key": "value"}')

    return vault
}

/**
 * Mock VaultManager/StorageProvider for tests that don't need actual git operations
 * Implements both VaultManager methods (commitAndPush) and StorageProvider methods (persist)
 */
export function createMockVaultManager(vaultPath: string) {
    return {
        path: vaultPath,
        // StorageProvider methods
        persist: async (_filePath: string, _operation: string) => ({
            success: true,
            error: undefined,
        }),
        syncIfStale: async () => {},
        sync: async () => ({ success: true }),
        // VaultManager methods (for compatibility with existing tests)
        commitAndPush: async (_filePath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitMoveAndPush: async (_sourcePath: string, _destPath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitDirectoryMoveAndPush: async (_sourcePaths: string[], _destPaths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitMultipleAndPush: async (_paths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        pull: async () => ({ success: true }),
        pullIfStale: async () => {},
        initialize: async () => {},
        onSessionConnect: async () => {},
    }
}

/**
 * Create a symlink in the test vault
 */
export async function createTestSymlink(vaultPath: string, linkPath: string, targetPath: string): Promise<string> {
    const absoluteLinkPath = join(vaultPath, linkPath)
    const dir = join(absoluteLinkPath, '..')
    await mkdir(dir, { recursive: true })
    await symlink(targetPath, absoluteLinkPath)
    return absoluteLinkPath
}

/**
 * Create a file outside the vault for symlink escape testing
 */
export async function createOutsideFile(content: string): Promise<{ path: string; cleanup: () => Promise<void> }> {
    const outsideDir = await mkdtemp(join(tmpdir(), 'tether-outside-'))
    const filePath = join(outsideDir, 'secret.txt')
    await writeFile(filePath, content, 'utf-8')
    return {
        path: filePath,
        cleanup: async () => {
            await rm(outsideDir, { recursive: true, force: true })
        },
    }
}

/**
 * Test vault for multi-repo testing
 */
export interface MultiRepoTestVault {
    basePath: string
    repos: Map<string, string> // repo name -> repo path
    cleanup: () => Promise<void>
}

/**
 * Create a multi-repo test vault with multiple "repo" directories
 */
export async function createMultiRepoTestVault(repoNames: string[]): Promise<MultiRepoTestVault> {
    const basePath = await mkdtemp(join(tmpdir(), 'tether-multi-'))
    const repos = new Map<string, string>()

    for (const name of repoNames) {
        const repoPath = join(basePath, name)
        await mkdir(repoPath, { recursive: true })
        repos.set(name, repoPath)
    }

    return {
        basePath,
        repos,
        cleanup: async () => {
            await rm(basePath, { recursive: true, force: true })
        },
    }
}

/**
 * Create a mock VaultManager for a single repo in multi-repo testing
 */
export function createMockRepoManager(repoPath: string) {
    return {
        path: repoPath,
        commitAndPush: async (_filePath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitMultipleAndPush: async (_paths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitMoveAndPush: async (_sourcePath: string, _destPath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitDirectoryMoveAndPush: async (_sourcePaths: string[], _destPaths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        persist: async (_filePath: string, _operation: string) => ({
            success: true,
            error: undefined,
        }),
        syncIfStale: async () => {},
        sync: async () => ({ success: true }),
        pull: async () => ({ success: true }),
        pullIfStale: async () => {},
        initialize: async () => {},
        onSessionConnect: async () => {},
    }
}

/**
 * Create a mock MultiVaultManager for testing cross-repo operations
 * This mock performs actual filesystem operations but mocks git commit/push
 */
export function createMockMultiVaultManager(multiRepoVault: MultiRepoTestVault) {
    const managers = new Map<string, ReturnType<typeof createMockRepoManager>>()

    for (const [name, repoPath] of multiRepoVault.repos) {
        managers.set(name, createMockRepoManager(repoPath))
    }

    const routePath = (path: string) => {
        const normalizedPath = path.replace(/^\/+|\/+$/g, '')
        if (!normalizedPath) {
            return { repoName: null, relativePath: '', manager: null }
        }
        const segments = normalizedPath.split('/')
        const repoName = segments[0]
        const relativePath = segments.slice(1).join('/')
        const manager = managers.get(repoName) || null
        return { repoName, relativePath, manager }
    }

    const getManagerForPath = (path: string) => {
        const normalizedPath = path.replace(/^\/+|\/+$/g, '')
        const segments = normalizedPath.split('/')
        const repoName = segments[0]
        const relativePath = segments.slice(1).join('/')
        const manager = managers.get(repoName)
        if (!manager) {
            throw new Error(`Repository '${repoName}' not found`)
        }
        return { manager, relativePath, repoName }
    }

    return {
        path: multiRepoVault.basePath,
        getRepoNames: () => Array.from(managers.keys()).sort(),
        getAllManagers: () => Array.from(managers.values()),
        routePath,
        getManagerForPath,
        isVirtualRoot: (path: string) => {
            const normalizedPath = path.replace(/^\/+|\/+$/g, '')
            return !normalizedPath
        },
        isRepoRoot: (path: string) => {
            const normalizedPath = path.replace(/^\/+|\/+$/g, '')
            if (!normalizedPath) return false
            const segments = normalizedPath.split('/')
            return segments.length === 1 && managers.has(segments[0])
        },
        // StorageProvider methods
        persist: async (_filePath: string, _operation: string) => ({
            success: true,
            error: undefined,
        }),
        syncIfStale: async () => {},
        sync: async () => ({ success: true }),
        onSessionConnect: async () => {},
        initialize: async () => {},
        // Move methods
        commitMoveAndPush: async (_sourcePath: string, _destPath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitDirectoryMoveAndPush: async (_sourcePaths: string[], _destPaths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        // Cross-repo file move - performs actual filesystem operations
        moveAcrossRepos: async (sourcePath: string, destPath: string) => {
            const {
                readFile: fsReadFile,
                writeFile: fsWriteFile,
                unlink,
                mkdir: fsMkdir,
            } = await import('node:fs/promises')
            const { dirname } = await import('node:path')

            const sourceRoute = getManagerForPath(sourcePath)
            const destRoute = getManagerForPath(destPath)

            const absoluteSource = join(sourceRoute.manager.path, sourceRoute.relativePath)
            const absoluteDest = join(destRoute.manager.path, destRoute.relativePath)

            // Read source, write to dest, delete source
            const content = await fsReadFile(absoluteSource, 'utf-8')
            await fsMkdir(dirname(absoluteDest), { recursive: true })
            await fsWriteFile(absoluteDest, content, 'utf-8')
            await unlink(absoluteSource)

            return {
                success: true,
                sha: 'abc123def456',
                error: undefined,
            }
        },
        // Cross-repo directory move - performs actual filesystem operations
        moveDirectoryAcrossRepos: async (sourcePath: string, destPath: string) => {
            const {
                readFile: fsReadFile,
                writeFile: fsWriteFile,
                unlink,
                mkdir: fsMkdir,
                readdir,
                rmdir,
                lstat,
            } = await import('node:fs/promises')
            const { dirname } = await import('node:path')

            const sourceRoute = getManagerForPath(sourcePath)
            const destRoute = getManagerForPath(destPath)

            const absoluteSourceDir = join(sourceRoute.manager.path, sourceRoute.relativePath)

            // Collect all files recursively
            const filesToMove: Array<{ relativePath: string; content: string }> = []

            async function collectFiles(dirPath: string, baseRelativePath: string): Promise<void> {
                const entries = await readdir(dirPath, { withFileTypes: true })
                for (const entry of entries) {
                    const entryPath = join(dirPath, entry.name)
                    const entryRelativePath = baseRelativePath ? `${baseRelativePath}/${entry.name}` : entry.name

                    if (entry.isDirectory()) {
                        await collectFiles(entryPath, entryRelativePath)
                    } else if (entry.isFile()) {
                        const content = await fsReadFile(entryPath, 'utf-8')
                        filesToMove.push({ relativePath: entryRelativePath, content })
                    }
                }
            }

            await collectFiles(absoluteSourceDir, '')

            if (filesToMove.length === 0) {
                throw new Error('Source directory is empty or contains no files')
            }

            // Write all files to destination
            for (const file of filesToMove) {
                const destFilePath = destRoute.relativePath
                    ? `${destRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absoluteDestPath = join(destRoute.manager.path, destFilePath)

                await fsMkdir(dirname(absoluteDestPath), { recursive: true })
                await fsWriteFile(absoluteDestPath, file.content, 'utf-8')
            }

            // Delete all source files
            for (const file of filesToMove) {
                const sourceFilePath = sourceRoute.relativePath
                    ? `${sourceRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absolutePath = join(sourceRoute.manager.path, sourceFilePath)
                await unlink(absolutePath)
            }

            // Clean up empty directories
            async function removeEmptyDirs(dirPath: string): Promise<void> {
                try {
                    const stats = await lstat(dirPath)
                    if (!stats.isDirectory()) return

                    const entries = await readdir(dirPath)
                    for (const entry of entries) {
                        await removeEmptyDirs(join(dirPath, entry))
                    }

                    const remainingEntries = await readdir(dirPath)
                    if (remainingEntries.length === 0) {
                        await rmdir(dirPath)
                    }
                } catch {
                    // Ignore errors
                }
            }

            await removeEmptyDirs(absoluteSourceDir)

            return {
                success: true,
                sha: 'abc123def456',
                error: undefined,
            }
        },
        // Cross-repo file copy - performs actual filesystem operations (source remains)
        copyAcrossRepos: async (sourcePath: string, destPath: string) => {
            const { readFile: fsReadFile, writeFile: fsWriteFile, mkdir: fsMkdir } = await import('node:fs/promises')
            const { dirname } = await import('node:path')

            const sourceRoute = getManagerForPath(sourcePath)
            const destRoute = getManagerForPath(destPath)

            const absoluteSource = join(sourceRoute.manager.path, sourceRoute.relativePath)
            const absoluteDest = join(destRoute.manager.path, destRoute.relativePath)

            // Read source, write to dest (don't delete source)
            const content = await fsReadFile(absoluteSource, 'utf-8')
            await fsMkdir(dirname(absoluteDest), { recursive: true })
            await fsWriteFile(absoluteDest, content, 'utf-8')

            return {
                success: true,
                sha: 'abc123def456',
                error: undefined,
            }
        },
        // Cross-repo directory copy - performs actual filesystem operations (source remains)
        copyDirectoryAcrossRepos: async (sourcePath: string, destPath: string) => {
            const {
                readFile: fsReadFile,
                writeFile: fsWriteFile,
                mkdir: fsMkdir,
                readdir,
            } = await import('node:fs/promises')
            const { dirname } = await import('node:path')

            const sourceRoute = getManagerForPath(sourcePath)
            const destRoute = getManagerForPath(destPath)

            const absoluteSourceDir = join(sourceRoute.manager.path, sourceRoute.relativePath)

            // Collect all files recursively
            const filesToCopy: Array<{ relativePath: string; content: string }> = []

            async function collectFiles(dirPath: string, baseRelativePath: string): Promise<void> {
                const entries = await readdir(dirPath, { withFileTypes: true })
                for (const entry of entries) {
                    const entryPath = join(dirPath, entry.name)
                    const entryRelativePath = baseRelativePath ? `${baseRelativePath}/${entry.name}` : entry.name

                    if (entry.isDirectory()) {
                        await collectFiles(entryPath, entryRelativePath)
                    } else if (entry.isFile()) {
                        const content = await fsReadFile(entryPath, 'utf-8')
                        filesToCopy.push({ relativePath: entryRelativePath, content })
                    }
                }
            }

            await collectFiles(absoluteSourceDir, '')

            if (filesToCopy.length === 0) {
                throw new Error('Source directory is empty or contains no files')
            }

            // Write all files to destination (don't delete source)
            for (const file of filesToCopy) {
                const destFilePath = destRoute.relativePath
                    ? `${destRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absoluteDestPath = join(destRoute.manager.path, destFilePath)

                await fsMkdir(dirname(absoluteDestPath), { recursive: true })
                await fsWriteFile(absoluteDestPath, file.content, 'utf-8')
            }

            return {
                success: true,
                sha: 'abc123def456',
                error: undefined,
            }
        },
        // Copy method for single-repo
        commitMultipleAndPush: async (_paths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
    }
}
