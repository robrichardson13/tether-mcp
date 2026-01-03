/**
 * create_directory tool - Create a directory (including nested paths) in the vault
 */

import { mkdir, lstat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validatePathWithSymlinks, validatePath } from './read_file.js'
import type { StorageProvider } from '../../storage/types.js'
import type { CreateDirectoryInput, CreateDirectoryOutput } from '../types.js'

export async function createDirectoryInVault(
    storageProvider: StorageProvider,
    input: CreateDirectoryInput,
): Promise<CreateDirectoryOutput> {
    const { path } = input

    // Validate the path first (basic traversal check)
    const absolutePath = validatePath(storageProvider.path, path)

    // Check if parent directories have symlink escapes
    // We need to check each parent segment that exists
    const parts = path.split('/')
    let currentPath = storageProvider.path
    for (const part of parts) {
        if (!part) continue
        currentPath = join(currentPath, part)
        try {
            // If this path exists, validate it for symlink escapes
            await validatePathWithSymlinks(storageProvider.path, parts.slice(0, parts.indexOf(part) + 1).join('/'))
        } catch (error) {
            const err = error as NodeJS.ErrnoException
            if (err.code === 'ENOENT') {
                // Path doesn't exist yet, that's fine
                break
            }
            throw error
        }
    }

    // Check if path already exists
    try {
        const stats = await lstat(absolutePath)
        if (stats.isDirectory()) {
            // Directory already exists - succeed silently (idempotent)
            return {
                success: true,
                path,
            }
        } else {
            // Path exists but is a file
            throw new Error(`Path exists but is not a directory: ${path}`)
        }
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code !== 'ENOENT') {
            throw error
        }
        // ENOENT is expected - directory doesn't exist yet
    }

    // Create the directory (including parent directories like mkdir -p)
    await mkdir(absolutePath, { recursive: true })

    // Git doesn't track empty directories, so we add a .gitkeep file
    const gitkeepPath = join(absolutePath, '.gitkeep')
    await writeFile(gitkeepPath, '', 'utf-8')

    // Persist changes via storage provider
    const result = await storageProvider.persist(`${path}/.gitkeep`, `Create directory ${path} via Tether`)

    if (!result.success) {
        throw new Error(result.error || 'Failed to persist changes')
    }

    return {
        success: true,
        path,
    }
}
