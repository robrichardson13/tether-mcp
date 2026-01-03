/**
 * write_file tool - Create or overwrite a file
 */

import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { StorageProvider } from '../../storage/types.js'
import type { WriteFileInput, WriteFileOutput } from '../types.js'

export async function writeFileToVault(
    storageProvider: StorageProvider,
    input: WriteFileInput,
): Promise<WriteFileOutput> {
    const { file_path, content } = input

    // Validate path (including symlink check)
    const absolutePath = await validatePathWithSymlinks(storageProvider.path, file_path)

    // Ensure directory exists
    const dir = dirname(absolutePath)
    await mkdir(dir, { recursive: true })

    // Write the file
    await writeFile(absolutePath, content, 'utf-8')

    // Persist changes via storage provider
    const result = await storageProvider.persist(file_path, `Update ${file_path} via Tether`)

    if (!result.success) {
        throw new Error(result.error || 'Failed to persist changes')
    }

    return {
        success: true,
    }
}
