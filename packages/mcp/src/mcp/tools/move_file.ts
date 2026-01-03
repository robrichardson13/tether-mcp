/**
 * move_file tool - Move or rename a file or directory within the vault
 */

import { rename, lstat, access, readdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { MoveCapableProvider } from '../../storage/types.js'
import type { MultiVaultManager } from '../../vault/multi-manager.js'
import type { MoveFileInput, MoveFileOutput } from '../types.js'

/**
 * Check if the storage provider is a MultiVaultManager
 */
function isMultiVaultManager(provider: unknown): provider is MultiVaultManager {
    return (
        typeof provider === 'object' &&
        provider !== null &&
        'getRepoNames' in provider &&
        typeof (provider as MultiVaultManager).getRepoNames === 'function'
    )
}

/**
 * Recursively collect all files in a directory (relative to vault root)
 */
async function collectFilesInDirectory(absoluteDirPath: string, vaultPath: string): Promise<string[]> {
    const files: string[] = []
    const entries = await readdir(absoluteDirPath, { withFileTypes: true })

    for (const entry of entries) {
        const absolutePath = join(absoluteDirPath, entry.name)
        if (entry.isDirectory()) {
            const nestedFiles = await collectFilesInDirectory(absolutePath, vaultPath)
            files.push(...nestedFiles)
        } else if (entry.isFile()) {
            files.push(relative(vaultPath, absolutePath))
        }
        // Skip symlinks and other types
    }

    return files
}

export async function moveFileInVault(
    storageProvider: MoveCapableProvider,
    input: MoveFileInput,
): Promise<MoveFileOutput> {
    const { source_path, destination_path } = input

    // Multi-repo mode: detect cross-repo moves
    if (isMultiVaultManager(storageProvider)) {
        const sourceRoute = storageProvider.routePath(source_path)
        const destRoute = storageProvider.routePath(destination_path)

        // Validate source repo exists
        if (!sourceRoute.manager) {
            const available = storageProvider.getRepoNames().join(', ')
            throw new Error(`Repository '${sourceRoute.repoName}' not found. Available: ${available}`)
        }

        // Validate destination repo exists
        if (!destRoute.manager) {
            const available = storageProvider.getRepoNames().join(', ')
            throw new Error(`Repository '${destRoute.repoName}' not found. Available: ${available}`)
        }

        // Check if this is a cross-repo move
        if (sourceRoute.repoName !== destRoute.repoName) {
            // Validate source exists and get its type
            const absoluteSourcePath = join(sourceRoute.manager.path, sourceRoute.relativePath)

            let isDirectory = false
            try {
                const sourceStats = await lstat(absoluteSourcePath)
                isDirectory = sourceStats.isDirectory()
            } catch (error) {
                const err = error as NodeJS.ErrnoException
                if (err.code === 'ENOENT') {
                    throw new Error(`Source not found: ${source_path}`)
                }
                throw error
            }

            // Cross-repo directory move
            if (isDirectory) {
                // Validate destination doesn't exist
                const absoluteDestPath = join(destRoute.manager.path, destRoute.relativePath)
                try {
                    await access(absoluteDestPath)
                    throw new Error(`Destination already exists: ${destination_path}`)
                } catch (error) {
                    const err = error as NodeJS.ErrnoException
                    if (err.code !== 'ENOENT') {
                        throw error
                    }
                }

                // Use cross-repo directory move
                const result = await storageProvider.moveDirectoryAcrossRepos(source_path, destination_path)

                if (!result.success) {
                    throw new Error(result.error || 'Failed to move directory across repositories')
                }

                return {
                    success: true,
                    source_path,
                    destination_path,
                }
            }

            // Validate destination doesn't exist
            const absoluteDestPath = join(destRoute.manager.path, destRoute.relativePath)
            try {
                await access(absoluteDestPath)
                throw new Error(`Destination already exists: ${destination_path}`)
            } catch (error) {
                const err = error as NodeJS.ErrnoException
                if (err.code !== 'ENOENT') {
                    throw error
                }
            }

            // Check destination directory exists
            const destDir = dirname(absoluteDestPath)
            try {
                const destDirStats = await lstat(destDir)
                if (!destDirStats.isDirectory()) {
                    throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
                }
            } catch (error) {
                const err = error as NodeJS.ErrnoException
                if (err.code === 'ENOENT') {
                    throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
                }
                throw error
            }

            // Use cross-repo move (read-before-delete pattern)
            const result = await storageProvider.moveAcrossRepos(source_path, destination_path)

            if (!result.success) {
                throw new Error(result.error || 'Failed to move file across repositories')
            }

            return {
                success: true,
                source_path,
                destination_path,
            }
        }

        // Same-repo move in multi-repo mode: route to the specific repo
        const absoluteSourcePath = join(sourceRoute.manager.path, sourceRoute.relativePath)
        const absoluteDestPath = join(destRoute.manager.path, destRoute.relativePath)

        // Check that source exists and determine if it's a file or directory
        let isDirectory = false
        try {
            const sourceStats = await lstat(absoluteSourcePath)
            isDirectory = sourceStats.isDirectory()
        } catch (error) {
            const err = error as NodeJS.ErrnoException
            if (err.code === 'ENOENT') {
                throw new Error(`Source not found: ${source_path}`)
            }
            throw error
        }

        // Check that destination does NOT exist
        try {
            await access(absoluteDestPath)
            throw new Error(`Destination already exists: ${destination_path}`)
        } catch (error) {
            const err = error as NodeJS.ErrnoException
            if (err.code !== 'ENOENT') {
                throw error
            }
        }

        // Check that destination directory exists
        const destDir = dirname(absoluteDestPath)
        try {
            const destDirStats = await lstat(destDir)
            if (!destDirStats.isDirectory()) {
                throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
            }
        } catch (error) {
            const err = error as NodeJS.ErrnoException
            if (err.code === 'ENOENT') {
                throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
            }
            throw error
        }

        if (isDirectory) {
            // For directories, collect all files before moving (for git staging)
            const filesInSource = await collectFilesInDirectory(absoluteSourcePath, sourceRoute.manager.path)

            // Perform the move
            await rename(absoluteSourcePath, absoluteDestPath)

            // Calculate new file paths after move (relative to repo)
            const filesInDest = filesInSource.map(f => {
                const relativeToDirSource = relative(sourceRoute.relativePath, f)
                return join(destRoute.relativePath, relativeToDirSource)
            })

            // Persist changes via storage provider
            const result = await sourceRoute.manager.commitDirectoryMoveAndPush(
                filesInSource,
                filesInDest,
                `Move directory ${source_path} to ${destination_path} via Tether`,
            )

            if (!result.success) {
                throw new Error(result.error || 'Failed to persist changes')
            }
        } else {
            // File move
            await rename(absoluteSourcePath, absoluteDestPath)

            // Persist changes via the repo's manager
            const result = await sourceRoute.manager.commitMoveAndPush(
                sourceRoute.relativePath,
                destRoute.relativePath,
                `Move ${source_path} to ${destination_path} via Tether`,
            )

            if (!result.success) {
                throw new Error(result.error || 'Failed to persist changes')
            }
        }

        return {
            success: true,
            source_path,
            destination_path,
        }
    }

    // Single-repo mode (original behavior)
    // Validate both paths (including symlink checks)
    const absoluteSourcePath = await validatePathWithSymlinks(storageProvider.path, source_path)
    const absoluteDestPath = await validatePathWithSymlinks(storageProvider.path, destination_path)

    // Check that source exists and determine if it's a file or directory
    let isDirectory = false
    try {
        const sourceStats = await lstat(absoluteSourcePath)
        isDirectory = sourceStats.isDirectory()
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`Source not found: ${source_path}`)
        }
        throw error
    }

    // Check that destination does NOT exist (no silent overwrite)
    try {
        await access(absoluteDestPath)
        // If we get here, the destination exists
        throw new Error(`Destination already exists: ${destination_path}`)
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code !== 'ENOENT') {
            throw error
        }
        // ENOENT is expected - destination shouldn't exist
    }

    // Check that destination directory exists
    const destDir = dirname(absoluteDestPath)
    try {
        const destDirStats = await lstat(destDir)
        if (!destDirStats.isDirectory()) {
            throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
        }
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`Destination directory does not exist: ${dirname(destination_path)}`)
        }
        throw error
    }

    if (isDirectory) {
        // For directories, collect all files before moving (for git staging)
        const filesInSource = await collectFilesInDirectory(absoluteSourcePath, storageProvider.path)

        // Perform the move
        await rename(absoluteSourcePath, absoluteDestPath)

        // Calculate new file paths after move
        const filesInDest = filesInSource.map(f => {
            const relativeToDirSource = relative(source_path, f)
            return join(destination_path, relativeToDirSource)
        })

        // Persist changes via storage provider (commit all file deletions and additions)
        const result = await storageProvider.commitDirectoryMoveAndPush(
            filesInSource,
            filesInDest,
            `Move directory ${source_path} to ${destination_path} via Tether`,
        )

        if (!result.success) {
            throw new Error(result.error || 'Failed to persist changes')
        }
    } else {
        // File move (original behavior)
        await rename(absoluteSourcePath, absoluteDestPath)

        // Persist changes via storage provider (commit both the deletion and addition)
        const result = await storageProvider.commitMoveAndPush(
            source_path,
            destination_path,
            `Move ${source_path} to ${destination_path} via Tether`,
        )

        if (!result.success) {
            throw new Error(result.error || 'Failed to persist changes')
        }
    }

    return {
        success: true,
        source_path,
        destination_path,
    }
}
