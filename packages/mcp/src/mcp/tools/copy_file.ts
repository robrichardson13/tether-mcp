/**
 * copy_file tool - Copy a file or directory within the vault
 */

import { copyFile as fsCopyFile, lstat, access, readdir, mkdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { CopyCapableProvider } from '../../storage/types.js'
import type { MultiVaultManager } from '../../vault/multi-manager.js'
import type { CopyFileInput, CopyFileOutput } from '../types.js'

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

/**
 * Recursively copy a directory
 */
async function copyDirectory(sourceDir: string, destDir: string): Promise<void> {
    await mkdir(destDir, { recursive: true })
    const entries = await readdir(sourceDir, { withFileTypes: true })

    for (const entry of entries) {
        const sourcePath = join(sourceDir, entry.name)
        const destPath = join(destDir, entry.name)

        if (entry.isDirectory()) {
            await copyDirectory(sourcePath, destPath)
        } else if (entry.isFile()) {
            await fsCopyFile(sourcePath, destPath)
        }
        // Skip symlinks and other types
    }
}

export async function copyFileInVault(
    storageProvider: CopyCapableProvider,
    input: CopyFileInput,
): Promise<CopyFileOutput> {
    const { source_path, destination_path } = input

    // Multi-repo mode: detect cross-repo copies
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

        // Check if this is a cross-repo copy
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

            // Cross-repo directory copy
            if (isDirectory) {
                // Use cross-repo directory copy
                const result = await storageProvider.copyDirectoryAcrossRepos!(source_path, destination_path)

                if (!result.success) {
                    throw new Error(result.error || 'Failed to copy directory across repositories')
                }

                return {
                    success: true,
                    source_path,
                    destination_path,
                }
            }

            // Cross-repo file copy
            const result = await storageProvider.copyAcrossRepos!(source_path, destination_path)

            if (!result.success) {
                throw new Error(result.error || 'Failed to copy file across repositories')
            }

            return {
                success: true,
                source_path,
                destination_path,
            }
        }

        // Same-repo copy in multi-repo mode: route to the specific repo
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
            // Copy directory
            await copyDirectory(absoluteSourcePath, absoluteDestPath)

            // Collect all files in destination for git staging
            const filesInDest = await collectFilesInDirectory(absoluteDestPath, sourceRoute.manager.path)

            // Persist changes via storage provider
            const result = await sourceRoute.manager.commitMultipleAndPush(
                filesInDest,
                `Copy directory ${source_path} to ${destination_path} via Tether`,
            )

            if (!result.success) {
                throw new Error(result.error || 'Failed to persist changes')
            }
        } else {
            // File copy
            await fsCopyFile(absoluteSourcePath, absoluteDestPath)

            // Persist changes via the repo's manager
            const result = await sourceRoute.manager.commitAndPush(
                destRoute.relativePath,
                `Copy ${source_path} to ${destination_path} via Tether`,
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
        // Copy directory
        await copyDirectory(absoluteSourcePath, absoluteDestPath)

        // Collect all files in destination for git staging
        const filesInDest = await collectFilesInDirectory(absoluteDestPath, storageProvider.path)

        // Persist changes via storage provider (commit all new files)
        const result = await storageProvider.commitMultipleAndPush(
            filesInDest,
            `Copy directory ${source_path} to ${destination_path} via Tether`,
        )

        if (!result.success) {
            throw new Error(result.error || 'Failed to persist changes')
        }
    } else {
        // File copy
        await fsCopyFile(absoluteSourcePath, absoluteDestPath)

        // Persist changes via storage provider (commit the new file)
        const result = await storageProvider.persist(
            destination_path,
            `Copy ${source_path} to ${destination_path} via Tether`,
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
