/**
 * delete_file tool - Delete a file from the vault
 */

import { unlink, lstat } from 'node:fs/promises'
import { validatePathWithSymlinks } from './read_file.js'
import type { StorageProvider } from '../../storage/types.js'
import type { DeleteFileInput, DeleteFileOutput } from '../types.js'

export async function deleteFileFromVault(
    storageProvider: StorageProvider,
    input: DeleteFileInput,
): Promise<DeleteFileOutput> {
    const { file_path } = input

    // Validate path (including symlink check)
    const absolutePath = await validatePathWithSymlinks(storageProvider.path, file_path)

    // Check that the path exists and is a file (not a directory)
    try {
        const stats = await lstat(absolutePath)
        if (stats.isDirectory()) {
            throw new Error(`Path is a directory: ${file_path}`)
        }
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`File not found: ${file_path}`)
        }
        throw error
    }

    // Delete the file
    await unlink(absolutePath)

    // Persist changes via storage provider
    const result = await storageProvider.persist(file_path, `Delete ${file_path} via Tether`)

    if (!result.success) {
        throw new Error(result.error || 'Failed to persist changes')
    }

    return {
        success: true,
    }
}
