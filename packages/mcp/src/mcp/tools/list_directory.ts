/**
 * list_directory tool - List files and folders in a directory
 */

import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { validatePath } from './read_file.js'
import type { ListDirectoryInput, ListDirectoryOutput, DirectoryEntry } from '../types.js'

async function listRecursive(vaultPath: string, dirPath: string, relativePath: string): Promise<DirectoryEntry[]> {
    const entries: DirectoryEntry[] = []
    const items = await readdir(dirPath, { withFileTypes: true })

    for (const item of items) {
        // Skip hidden files and .git directory
        if (item.name.startsWith('.')) {
            continue
        }

        const itemPath = join(dirPath, item.name)
        const itemRelativePath = relativePath ? `${relativePath}/${item.name}` : item.name
        const stats = await stat(itemPath)

        if (item.isDirectory()) {
            entries.push({
                name: item.name,
                type: 'directory',
                path: itemRelativePath,
                modified_at: stats.mtime.toISOString(),
            })

            // Recurse into subdirectory
            const subEntries = await listRecursive(vaultPath, itemPath, itemRelativePath)
            entries.push(...subEntries)
        } else {
            entries.push({
                name: item.name,
                type: 'file',
                path: itemRelativePath,
                modified_at: stats.mtime.toISOString(),
                size: stats.size,
            })
        }
    }

    return entries
}

export async function listDirectoryInVault(vaultPath: string, input: ListDirectoryInput): Promise<ListDirectoryOutput> {
    const { path: dirPath = '', recursive = false } = input

    // Validate path
    const absolutePath = validatePath(vaultPath, dirPath)

    let entries: DirectoryEntry[]

    if (recursive) {
        entries = await listRecursive(vaultPath, absolutePath, dirPath)
    } else {
        const items = await readdir(absolutePath, { withFileTypes: true })
        entries = []

        for (const item of items) {
            // Skip hidden files and .git directory
            if (item.name.startsWith('.')) {
                continue
            }

            const itemPath = join(absolutePath, item.name)
            const itemRelativePath = dirPath ? `${dirPath}/${item.name}` : item.name
            const stats = await stat(itemPath)

            if (item.isDirectory()) {
                entries.push({
                    name: item.name,
                    type: 'directory',
                    path: itemRelativePath,
                    modified_at: stats.mtime.toISOString(),
                })
            } else {
                entries.push({
                    name: item.name,
                    type: 'file',
                    path: itemRelativePath,
                    modified_at: stats.mtime.toISOString(),
                    size: stats.size,
                })
            }
        }
    }

    // Sort: directories first, then alphabetically
    entries.sort((a, b) => {
        if (a.type !== b.type) {
            return a.type === 'directory' ? -1 : 1
        }
        return a.name.localeCompare(b.name)
    })

    return { entries }
}
