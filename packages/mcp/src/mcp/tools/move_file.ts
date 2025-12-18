/**
 * move_file tool - Move or rename a file within the vault
 */

import { rename, lstat, access } from 'node:fs/promises'
import { dirname } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { VaultManager } from '../../vault/index.js'
import type { MoveFileInput, MoveFileOutput } from '../types.js'

export async function moveFileInVault(vaultManager: VaultManager, input: MoveFileInput): Promise<MoveFileOutput> {
    const { source_path, destination_path } = input

    // Validate both paths (including symlink checks)
    const absoluteSourcePath = await validatePathWithSymlinks(vaultManager.path, source_path)
    const absoluteDestPath = await validatePathWithSymlinks(vaultManager.path, destination_path)

    // Check that source exists and is a file (not a directory)
    try {
        const sourceStats = await lstat(absoluteSourcePath)
        if (sourceStats.isDirectory()) {
            throw new Error(`Source path is a directory: ${source_path}`)
        }
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`Source file not found: ${source_path}`)
        }
        throw error
    }

    // Check that destination does NOT exist (no silent overwrite)
    try {
        await access(absoluteDestPath)
        // If we get here, the file exists
        throw new Error(`Destination file already exists: ${destination_path}`)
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

    // Perform the move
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

    return {
        success: true,
        source_path,
        destination_path,
    }
}
