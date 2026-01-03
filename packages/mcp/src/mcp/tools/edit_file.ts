/**
 * edit_file tool - Surgical string replacement within a file
 */

import { readFile, writeFile } from 'node:fs/promises'
import { validatePathWithSymlinks } from './read_file.js'
import type { StorageProvider } from '../../storage/types.js'
import type { EditFileInput, EditFileOutput } from '../types.js'

export async function editFileInVault(storageProvider: StorageProvider, input: EditFileInput): Promise<EditFileOutput> {
    const { file_path, old_string, new_string, replace_all = false } = input

    // Validate inputs
    if (old_string === new_string) {
        throw new Error('old_string and new_string must be different')
    }

    // Validate path (including symlink check)
    const absolutePath = await validatePathWithSymlinks(storageProvider.path, file_path)

    // Read the file
    let content: string
    try {
        content = await readFile(absolutePath, 'utf-8')
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`File not found: ${file_path}`)
        }
        throw error
    }

    // Count occurrences
    const occurrences = content.split(old_string).length - 1

    if (occurrences === 0) {
        throw new Error(`String not found in file: "${old_string.slice(0, 50)}${old_string.length > 50 ? '...' : ''}"`)
    }

    if (!replace_all && occurrences > 1) {
        throw new Error(
            `Found ${occurrences} occurrences of the string. Use replace_all=true to replace all, or provide more context to make the match unique.`,
        )
    }

    // Perform replacement
    let newContent: string
    let replacements: number

    if (replace_all) {
        newContent = content.split(old_string).join(new_string)
        replacements = occurrences
    } else {
        newContent = content.replace(old_string, new_string)
        replacements = 1
    }

    // Write the file
    await writeFile(absolutePath, newContent, 'utf-8')

    // Persist changes via storage provider
    const result = await storageProvider.persist(file_path, `Edit ${file_path} via Tether`)

    if (!result.success) {
        throw new Error(result.error || 'Failed to persist changes')
    }

    return {
        success: true,
        replacements,
    }
}
