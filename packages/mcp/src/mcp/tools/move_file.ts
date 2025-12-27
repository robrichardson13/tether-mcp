/**
 * move_file tool - Move or rename a file or directory within the vault
 */

import { rename, lstat, access, readdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { VaultManager } from '../../vault/index.js'
import type { MoveFileInput, MoveFileOutput } from '../types.js'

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

export async function moveFileInVault(vaultManager: VaultManager, input: MoveFileInput): Promise<MoveFileOutput> {
    const { source_path, destination_path } = input

    // Validate both paths (including symlink checks)
    const absoluteSourcePath = await validatePathWithSymlinks(vaultManager.path, source_path)
    const absoluteDestPath = await validatePathWithSymlinks(vaultManager.path, destination_path)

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
        const filesInSource = await collectFilesInDirectory(absoluteSourcePath, vaultManager.path)

        // Perform the move
        await rename(absoluteSourcePath, absoluteDestPath)

        // Calculate new file paths after move
        const filesInDest = filesInSource.map(f => {
            const relativeToDirSource = relative(source_path, f)
            return join(destination_path, relativeToDirSource)
        })

        // Persist changes via storage provider (commit all file deletions and additions)
        const result = await vaultManager.commitDirectoryMoveAndPush(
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
        const result = await vaultManager.commitMoveAndPush(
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
