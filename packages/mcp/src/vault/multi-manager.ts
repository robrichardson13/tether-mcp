/**
 * Multi-Vault Manager - Manages multiple git repositories as a unified filesystem
 *
 * Implements the StorageProvider interface for multi-repo setups.
 * Each repo gets a top-level folder (derived from repo name).
 */

import { join } from 'node:path'
import { VaultManager } from './manager.js'
import { parseRepoName } from './types.js'
import type { MultiVaultConfig, CommitResult } from './types.js'
import type { StorageProvider, StorageResult } from '../storage/types.js'

/**
 * Result of path routing - identifies which repo a path belongs to
 */
export interface PathRoute {
    /** The repo name (null for virtual root) */
    repoName: string | null
    /** Path relative to the repo root */
    relativePath: string
    /** The VaultManager for this repo (null for virtual root) */
    manager: VaultManager | null
}

export class MultiVaultManager implements StorageProvider {
    private managers: Map<string, VaultManager> = new Map()
    private config: MultiVaultConfig
    private initialized = false

    constructor(config: MultiVaultConfig) {
        this.config = config
    }

    /**
     * Get the base path where all repos are stored
     */
    get path(): string {
        return this.config.basePath
    }

    /**
     * Get all repo names (alphabetically sorted)
     */
    getRepoNames(): string[] {
        return Array.from(this.managers.keys()).sort()
    }

    /**
     * Get all VaultManagers
     */
    getAllManagers(): VaultManager[] {
        return Array.from(this.managers.values())
    }

    /**
     * Route a path to the appropriate repo
     * @param path - Path relative to the virtual root (e.g., "notes/file.md")
     * @returns PathRoute with repo info and relative path
     */
    routePath(path: string): PathRoute {
        // Normalize path - remove leading/trailing slashes
        const normalizedPath = path.replace(/^\/+|\/+$/g, '')

        // Empty path = virtual root
        if (!normalizedPath) {
            return { repoName: null, relativePath: '', manager: null }
        }

        // Split path to get first segment (repo name)
        const segments = normalizedPath.split('/')
        const repoName = segments[0]
        const relativePath = segments.slice(1).join('/')

        // Check if repo exists
        const manager = this.managers.get(repoName)
        if (!manager) {
            return { repoName, relativePath, manager: null }
        }

        return { repoName, relativePath, manager }
    }

    /**
     * Get the manager for a path, throwing descriptive errors for invalid paths
     */
    getManagerForPath(path: string): { manager: VaultManager; relativePath: string; repoName: string } {
        const route = this.routePath(path)

        if (route.repoName === null) {
            throw new Error('Path is the virtual root, not a file')
        }

        if (!route.manager) {
            const available = this.getRepoNames().join(', ')
            throw new Error(`Repository '${route.repoName}' not found. Available: ${available}`)
        }

        return {
            manager: route.manager,
            relativePath: route.relativePath,
            repoName: route.repoName,
        }
    }

    /**
     * Check if a path points to a repo root folder
     */
    isRepoRoot(path: string): boolean {
        const route = this.routePath(path)
        return route.repoName !== null && route.manager !== null && route.relativePath === ''
    }

    /**
     * Check if a path points to the virtual root
     */
    isVirtualRoot(path: string): boolean {
        const route = this.routePath(path)
        return route.repoName === null
    }

    /**
     * Initialize all repositories in parallel
     * Fails if any repo fails to clone (all-or-nothing)
     */
    async initialize(): Promise<void> {
        if (this.initialized) {
            return
        }

        // Parse repo URLs and validate uniqueness
        const repoConfigs: Array<{ name: string; url: string }> = []
        const seenNames = new Set<string>()

        for (const url of this.config.repoUrls) {
            const trimmedUrl = url.trim()
            if (!trimmedUrl) continue

            const name = parseRepoName(trimmedUrl)

            if (seenNames.has(name)) {
                throw new Error(
                    `Duplicate repository name '${name}' detected. ` +
                        `Each repository must have a unique name. ` +
                        `Check your GITHUB_REPO_URLS configuration.`,
                )
            }

            seenNames.add(name)
            repoConfigs.push({ name, url: trimmedUrl })
        }

        if (repoConfigs.length === 0) {
            throw new Error('No valid repository URLs found in GITHUB_REPO_URLS')
        }

        console.log(`[vault:multi] Initializing ${repoConfigs.length} repositories...`)

        // Create VaultManagers for each repo
        const initPromises = repoConfigs.map(async ({ name, url }) => {
            const localPath = join(this.config.basePath, name)
            const manager = new VaultManager({
                repoUrl: url,
                pat: this.config.pat,
                localPath,
            })

            console.log(`[vault:${name}] Initializing...`)

            try {
                await manager.initialize()
                console.log(`[vault:${name}] Ready`)
                return { name, manager }
            } catch (error) {
                console.error(`[vault:${name}] Failed to initialize:`, error)
                throw new Error(`Failed to initialize repository '${name}': ${(error as Error).message}`)
            }
        })

        // Initialize all in parallel (fail if any fails)
        const results = await Promise.all(initPromises)

        // Store all managers
        for (const { name, manager } of results) {
            this.managers.set(name, manager)
        }

        this.initialized = true
        console.log(`[vault:multi] All ${results.length} repositories initialized`)
    }

    // ============================================
    // StorageProvider interface methods
    // ============================================

    /**
     * Persist changes for a file (StorageProvider interface)
     * Routes to the appropriate repo's manager.
     */
    async persist(filePath: string, operation: string): Promise<StorageResult> {
        const { manager, relativePath, repoName } = this.getManagerForPath(filePath)
        console.log(`[vault:${repoName}] Persisting: ${relativePath}`)
        return manager.persist(relativePath, operation)
    }

    /**
     * Sync with remote if stale (StorageProvider interface)
     * Syncs all repos in parallel.
     */
    async syncIfStale(): Promise<void> {
        const promises = Array.from(this.managers.entries()).map(async ([name, manager]) => {
            try {
                await manager.syncIfStale()
            } catch (error) {
                console.warn(`[vault:${name}] Sync if stale failed:`, error)
                // Don't fail - other repos may succeed
            }
        })

        await Promise.allSettled(promises)
    }

    /**
     * Full sync with remote (StorageProvider interface)
     * Syncs all repos in parallel, aggregates results.
     */
    async sync(): Promise<StorageResult> {
        const results = await Promise.allSettled(
            Array.from(this.managers.entries()).map(async ([name, manager]) => {
                const result = await manager.sync()
                return { name, result }
            }),
        )

        const errors: string[] = []
        for (const result of results) {
            if (result.status === 'rejected') {
                errors.push(result.reason?.message || 'Unknown error')
            } else if (!result.value.result.success) {
                errors.push(`${result.value.name}: ${result.value.result.error}`)
            }
        }

        if (errors.length > 0) {
            return { success: false, error: errors.join('; ') }
        }

        return { success: true }
    }

    /**
     * Called when a new session connects - sync all repos
     */
    async onSessionConnect(): Promise<void> {
        console.log('[vault:multi] Session connected, syncing all repositories...')

        const results = await Promise.allSettled(
            Array.from(this.managers.entries()).map(async ([name, manager]) => {
                console.log(`[vault:${name}] Pulling latest...`)
                await manager.onSessionConnect()
                console.log(`[vault:${name}] Synced`)
            }),
        )

        const failures = results.filter(r => r.status === 'rejected')
        if (failures.length > 0) {
            console.warn(`[vault:multi] ${failures.length} repo(s) failed to sync`)
        }
    }

    // ============================================
    // Multi-repo specific methods
    // ============================================

    /**
     * Commit and push for a specific path
     * Used by move operations and other tools
     */
    async commitAndPush(filePath: string, message: string): Promise<CommitResult> {
        const { manager, relativePath, repoName } = this.getManagerForPath(filePath)
        console.log(`[vault:${repoName}] Committing: ${relativePath}`)
        return manager.commitAndPush(relativePath, message)
    }

    /**
     * Commit a move operation within a single repo
     */
    async commitMoveAndPush(sourcePath: string, destPath: string, message: string): Promise<CommitResult> {
        const sourceRoute = this.getManagerForPath(sourcePath)
        const destRoute = this.getManagerForPath(destPath)

        if (sourceRoute.repoName !== destRoute.repoName) {
            throw new Error('Use moveAcrossRepos for cross-repo moves')
        }

        console.log(`[vault:${sourceRoute.repoName}] Moving: ${sourceRoute.relativePath} -> ${destRoute.relativePath}`)
        return sourceRoute.manager.commitMoveAndPush(sourceRoute.relativePath, destRoute.relativePath, message)
    }

    /**
     * Commit a directory move operation within a single repo
     */
    async commitDirectoryMoveAndPush(
        sourcePaths: string[],
        destPaths: string[],
        message: string,
    ): Promise<CommitResult> {
        if (sourcePaths.length === 0) {
            return { success: true, sha: '' }
        }

        // All paths must be in the same repo
        const sourceRoute = this.getManagerForPath(sourcePaths[0])

        // Convert all paths to relative paths
        const relativeSourcePaths = sourcePaths.map(p => this.getManagerForPath(p).relativePath)
        const relativeDestPaths = destPaths.map(p => this.getManagerForPath(p).relativePath)

        console.log(`[vault:${sourceRoute.repoName}] Moving directory (${sourcePaths.length} files)`)
        return sourceRoute.manager.commitDirectoryMoveAndPush(relativeSourcePaths, relativeDestPaths, message)
    }

    /**
     * Move a file across repositories using read-before-delete pattern
     * Safe: reads source into memory, writes to dest, only deletes source after success
     */
    async moveAcrossRepos(sourcePath: string, destPath: string): Promise<CommitResult> {
        const sourceRoute = this.getManagerForPath(sourcePath)
        const destRoute = this.getManagerForPath(destPath)

        if (sourceRoute.repoName === destRoute.repoName) {
            throw new Error('Source and destination are in the same repository. Use regular move.')
        }

        console.log(
            `[vault:multi] Cross-repo move: ${sourceRoute.repoName}/${sourceRoute.relativePath} -> ${destRoute.repoName}/${destRoute.relativePath}`,
        )

        // Step 1: Read source file content
        const { readFile } = await import('node:fs/promises')
        const absoluteSourcePath = join(sourceRoute.manager.path, sourceRoute.relativePath)

        let content: string
        try {
            content = await readFile(absoluteSourcePath, 'utf-8')
        } catch (error) {
            throw new Error(`Failed to read source file: ${(error as Error).message}`)
        }

        // Step 2: Write to destination repo
        const { writeFile, mkdir } = await import('node:fs/promises')
        const { dirname } = await import('node:path')
        const absoluteDestPath = join(destRoute.manager.path, destRoute.relativePath)

        try {
            // Ensure destination directory exists
            await mkdir(dirname(absoluteDestPath), { recursive: true })
            await writeFile(absoluteDestPath, content, 'utf-8')

            // Commit and push to destination
            const destResult = await destRoute.manager.commitAndPush(
                destRoute.relativePath,
                `Add ${destRoute.relativePath} (moved from ${sourceRoute.repoName}/) via Tether`,
            )

            if (!destResult.success) {
                // Rollback: remove the written file
                const { unlink } = await import('node:fs/promises')
                try {
                    await unlink(absoluteDestPath)
                } catch {
                    // Ignore cleanup errors
                }
                throw new Error(`Failed to persist file to destination: ${destResult.error}`)
            }
        } catch (error) {
            throw new Error(`Failed to write to destination: ${(error as Error).message}`)
        }

        // Step 3: Delete from source repo (only after destination succeeded)
        try {
            const { unlink } = await import('node:fs/promises')
            await unlink(absoluteSourcePath)

            const sourceResult = await sourceRoute.manager.commitAndPush(
                sourceRoute.relativePath,
                `Remove ${sourceRoute.relativePath} (moved to ${destRoute.repoName}/) via Tether`,
            )

            if (!sourceResult.success) {
                // Warning: destination has the file, source deletion failed to persist
                // The file now exists in both places (data is safe, but duplicated)
                console.error(`[vault:multi] Warning: Source deletion failed to push. File exists in both repos.`)
                return {
                    success: true, // Operation partially succeeded
                    sha: sourceResult.sha,
                    error: `File copied to destination but source deletion failed: ${sourceResult.error}`,
                }
            }

            return sourceResult
        } catch (error) {
            // Warning: destination has the file, source deletion failed
            console.error(`[vault:multi] Warning: Source deletion failed. File may exist in both repos.`)
            return {
                success: true, // Operation partially succeeded
                sha: '',
                error: `File copied to destination but source deletion failed: ${(error as Error).message}`,
            }
        }
    }

    /**
     * Pull if stale for a specific repo
     */
    async pullIfStale(): Promise<void> {
        await this.syncIfStale()
    }

    /**
     * Move a directory across repositories
     * Uses read-before-delete pattern for all files in the directory
     * Safe: reads all source files, writes to dest, only deletes source after success
     */
    async moveDirectoryAcrossRepos(sourcePath: string, destPath: string): Promise<CommitResult> {
        const sourceRoute = this.getManagerForPath(sourcePath)
        const destRoute = this.getManagerForPath(destPath)

        if (sourceRoute.repoName === destRoute.repoName) {
            throw new Error('Source and destination are in the same repository. Use regular move.')
        }

        console.log(
            `[vault:multi] Cross-repo directory move: ${sourceRoute.repoName}/${sourceRoute.relativePath} -> ${destRoute.repoName}/${destRoute.relativePath}`,
        )

        const { readFile, writeFile, mkdir, unlink, readdir, rmdir, lstat } = await import('node:fs/promises')
        const { dirname } = await import('node:path')

        // Step 1: Recursively collect all files in the source directory
        const absoluteSourceDir = join(sourceRoute.manager.path, sourceRoute.relativePath)
        const filesToMove: Array<{ relativePath: string; content: string }> = []

        async function collectFiles(dirPath: string, baseRelativePath: string): Promise<void> {
            const entries = await readdir(dirPath, { withFileTypes: true })
            for (const entry of entries) {
                const entryPath = join(dirPath, entry.name)
                const entryRelativePath = baseRelativePath ? `${baseRelativePath}/${entry.name}` : entry.name

                if (entry.isDirectory()) {
                    await collectFiles(entryPath, entryRelativePath)
                } else if (entry.isFile()) {
                    const content = await readFile(entryPath, 'utf-8')
                    filesToMove.push({ relativePath: entryRelativePath, content })
                }
                // Skip symlinks and other types
            }
        }

        try {
            await collectFiles(absoluteSourceDir, '')
        } catch (error) {
            throw new Error(`Failed to read source directory: ${(error as Error).message}`)
        }

        if (filesToMove.length === 0) {
            throw new Error('Source directory is empty or contains no files')
        }

        console.log(`[vault:multi] Moving ${filesToMove.length} files across repos`)

        // Step 2: Write all files to destination repo
        const destFilePaths: string[] = []
        try {
            for (const file of filesToMove) {
                const destFilePath = destRoute.relativePath
                    ? `${destRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absoluteDestPath = join(destRoute.manager.path, destFilePath)

                // Ensure destination directory exists
                await mkdir(dirname(absoluteDestPath), { recursive: true })
                await writeFile(absoluteDestPath, file.content, 'utf-8')
                destFilePaths.push(destFilePath)
            }

            // Step 3: Commit and push to destination
            const destResult = await destRoute.manager.commitMultipleAndPush(
                destFilePaths,
                `Add ${destRoute.relativePath}/ (${filesToMove.length} files moved from ${sourceRoute.repoName}/) via Tether`,
            )

            if (!destResult.success) {
                // Rollback: remove all written files
                for (const destFilePath of destFilePaths) {
                    const absolutePath = join(destRoute.manager.path, destFilePath)
                    try {
                        await unlink(absolutePath)
                    } catch {
                        // Ignore cleanup errors
                    }
                }
                throw new Error(`Failed to persist files to destination: ${destResult.error}`)
            }
        } catch (error) {
            throw new Error(`Failed to write to destination: ${(error as Error).message}`)
        }

        // Step 4: Delete all files from source repo
        const sourceFilePaths: string[] = []
        try {
            for (const file of filesToMove) {
                const sourceFilePath = sourceRoute.relativePath
                    ? `${sourceRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absolutePath = join(sourceRoute.manager.path, sourceFilePath)
                await unlink(absolutePath)
                sourceFilePaths.push(sourceFilePath)
            }

            // Step 5: Clean up empty directories in source (bottom-up)
            async function removeEmptyDirs(dirPath: string): Promise<void> {
                try {
                    const stats = await lstat(dirPath)
                    if (!stats.isDirectory()) return

                    const entries = await readdir(dirPath)
                    // First, recursively clean subdirectories
                    for (const entry of entries) {
                        await removeEmptyDirs(join(dirPath, entry))
                    }

                    // Then try to remove this directory if it's now empty
                    const remainingEntries = await readdir(dirPath)
                    if (remainingEntries.length === 0) {
                        await rmdir(dirPath)
                    }
                } catch {
                    // Ignore errors - directory might not be empty or doesn't exist
                }
            }

            await removeEmptyDirs(absoluteSourceDir)

            // Step 6: Commit and push deletions to source
            const sourceResult = await sourceRoute.manager.commitMultipleAndPush(
                sourceFilePaths,
                `Remove ${sourceRoute.relativePath}/ (${filesToMove.length} files moved to ${destRoute.repoName}/) via Tether`,
            )

            if (!sourceResult.success) {
                // Warning: destination has the files, source deletion failed to persist
                // The files now exist in both places (data is safe, but duplicated)
                console.error(`[vault:multi] Warning: Source deletion failed to push. Files may exist in both repos.`)
                return {
                    success: true, // Operation partially succeeded
                    sha: sourceResult.sha,
                    error: `Files copied to destination but source deletion failed: ${sourceResult.error}`,
                }
            }

            return sourceResult
        } catch (error) {
            // Warning: destination has the files, source deletion failed
            console.error(`[vault:multi] Warning: Source deletion failed. Files may exist in both repos.`)
            return {
                success: true, // Operation partially succeeded
                sha: '',
                error: `Files copied to destination but source deletion failed: ${(error as Error).message}`,
            }
        }
    }

    /**
     * Copy a file across repositories
     * Reads source and writes to destination without modifying source
     */
    async copyAcrossRepos(sourcePath: string, destPath: string): Promise<CommitResult> {
        const sourceRoute = this.getManagerForPath(sourcePath)
        const destRoute = this.getManagerForPath(destPath)

        if (sourceRoute.repoName === destRoute.repoName) {
            throw new Error('Source and destination are in the same repository. Use regular copy.')
        }

        console.log(
            `[vault:multi] Cross-repo copy: ${sourceRoute.repoName}/${sourceRoute.relativePath} -> ${destRoute.repoName}/${destRoute.relativePath}`,
        )

        // Step 1: Read source file content
        const { readFile } = await import('node:fs/promises')
        const absoluteSourcePath = join(sourceRoute.manager.path, sourceRoute.relativePath)

        let content: string
        try {
            content = await readFile(absoluteSourcePath, 'utf-8')
        } catch (error) {
            throw new Error(`Failed to read source file: ${(error as Error).message}`)
        }

        // Step 2: Write to destination repo
        const { writeFile, mkdir } = await import('node:fs/promises')
        const { dirname } = await import('node:path')
        const absoluteDestPath = join(destRoute.manager.path, destRoute.relativePath)

        try {
            // Ensure destination directory exists
            await mkdir(dirname(absoluteDestPath), { recursive: true })
            await writeFile(absoluteDestPath, content, 'utf-8')

            // Commit and push to destination
            const destResult = await destRoute.manager.commitAndPush(
                destRoute.relativePath,
                `Add ${destRoute.relativePath} (copied from ${sourceRoute.repoName}/) via Tether`,
            )

            if (!destResult.success) {
                // Rollback: remove the written file
                const { unlink } = await import('node:fs/promises')
                try {
                    await unlink(absoluteDestPath)
                } catch {
                    // Ignore cleanup errors
                }
                throw new Error(`Failed to persist file to destination: ${destResult.error}`)
            }

            return destResult
        } catch (error) {
            throw new Error(`Failed to write to destination: ${(error as Error).message}`)
        }
    }

    /**
     * Copy a directory across repositories
     * Reads all source files and writes them to destination without modifying source
     */
    async copyDirectoryAcrossRepos(sourcePath: string, destPath: string): Promise<CommitResult> {
        const sourceRoute = this.getManagerForPath(sourcePath)
        const destRoute = this.getManagerForPath(destPath)

        if (sourceRoute.repoName === destRoute.repoName) {
            throw new Error('Source and destination are in the same repository. Use regular copy.')
        }

        console.log(
            `[vault:multi] Cross-repo directory copy: ${sourceRoute.repoName}/${sourceRoute.relativePath} -> ${destRoute.repoName}/${destRoute.relativePath}`,
        )

        const { readFile, writeFile, mkdir, unlink, readdir } = await import('node:fs/promises')
        const { dirname } = await import('node:path')

        // Step 1: Recursively collect all files in the source directory
        const absoluteSourceDir = join(sourceRoute.manager.path, sourceRoute.relativePath)
        const filesToCopy: Array<{ relativePath: string; content: string }> = []

        async function collectFiles(dirPath: string, baseRelativePath: string): Promise<void> {
            const entries = await readdir(dirPath, { withFileTypes: true })
            for (const entry of entries) {
                const entryPath = join(dirPath, entry.name)
                const entryRelativePath = baseRelativePath ? `${baseRelativePath}/${entry.name}` : entry.name

                if (entry.isDirectory()) {
                    await collectFiles(entryPath, entryRelativePath)
                } else if (entry.isFile()) {
                    const content = await readFile(entryPath, 'utf-8')
                    filesToCopy.push({ relativePath: entryRelativePath, content })
                }
                // Skip symlinks and other types
            }
        }

        try {
            await collectFiles(absoluteSourceDir, '')
        } catch (error) {
            throw new Error(`Failed to read source directory: ${(error as Error).message}`)
        }

        if (filesToCopy.length === 0) {
            throw new Error('Source directory is empty or contains no files')
        }

        console.log(`[vault:multi] Copying ${filesToCopy.length} files across repos`)

        // Step 2: Write all files to destination repo
        const destFilePaths: string[] = []
        try {
            for (const file of filesToCopy) {
                const destFilePath = destRoute.relativePath
                    ? `${destRoute.relativePath}/${file.relativePath}`
                    : file.relativePath
                const absoluteDestPath = join(destRoute.manager.path, destFilePath)

                // Ensure destination directory exists
                await mkdir(dirname(absoluteDestPath), { recursive: true })
                await writeFile(absoluteDestPath, file.content, 'utf-8')
                destFilePaths.push(destFilePath)
            }

            // Step 3: Commit and push to destination
            const destResult = await destRoute.manager.commitMultipleAndPush(
                destFilePaths,
                `Add ${destRoute.relativePath}/ (${filesToCopy.length} files copied from ${sourceRoute.repoName}/) via Tether`,
            )

            if (!destResult.success) {
                // Rollback: remove all written files
                for (const destFilePath of destFilePaths) {
                    const absolutePath = join(destRoute.manager.path, destFilePath)
                    try {
                        await unlink(absolutePath)
                    } catch {
                        // Ignore cleanup errors
                    }
                }
                throw new Error(`Failed to persist files to destination: ${destResult.error}`)
            }

            return destResult
        } catch (error) {
            throw new Error(`Failed to write to destination: ${(error as Error).message}`)
        }
    }
}

/**
 * Create a MultiVaultManager from environment variables
 */
export function createMultiVaultManagerFromEnv(): MultiVaultManager {
    const repoUrlsStr = process.env.GITHUB_REPO_URLS
    const pat = process.env.GITHUB_PAT
    const basePath = process.env.VAULT_PATH || '/data/vault'

    if (!repoUrlsStr) {
        throw new Error('GITHUB_REPO_URLS environment variable is required')
    }
    if (!pat) {
        throw new Error('GITHUB_PAT environment variable is required')
    }

    const repoUrls = repoUrlsStr
        .split(',')
        .map(url => url.trim())
        .filter(url => url.length > 0)

    if (repoUrls.length === 0) {
        throw new Error('GITHUB_REPO_URLS must contain at least one valid URL')
    }

    return new MultiVaultManager({
        repoUrls,
        pat,
        basePath,
    })
}
