/**
 * write_file tool - Create or overwrite a file
 */

import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { validatePathWithSymlinks } from './read_file.js'
import type { VaultManager } from '../../vault/index.js'
import type { WriteFileInput, WriteFileOutput } from '../types.js'

export async function writeFileToVault(vaultManager: VaultManager, input: WriteFileInput): Promise<WriteFileOutput> {
    const { file_path, content } = input

    // Validate path (including symlink check)
    const absolutePath = await validatePathWithSymlinks(vaultManager.path, file_path)

    // Ensure directory exists
    const dir = dirname(absolutePath)
    await mkdir(dir, { recursive: true })

    // Write the file
    await writeFile(absolutePath, content, 'utf-8')

    // Commit and push
    const result = await vaultManager.commitAndPush(file_path, `Update ${file_path} via Tether`)

    if (!result.success) {
        throw new Error(result.error || 'Failed to commit and push')
    }

    return {
        success: true,
        sha: result.sha,
    }
}
