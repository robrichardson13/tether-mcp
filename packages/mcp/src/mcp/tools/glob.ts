/**
 * glob tool - Find files matching a glob pattern
 */

import { stat, lstat, realpath } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GlobInput, GlobOutput, FileMatch } from '../types.js'

/**
 * Check if a file path is safely within the vault (handles symlinks)
 */
async function isPathSafe(vaultPath: string, filePath: string): Promise<boolean> {
    try {
        const resolvedVault = resolve(vaultPath)
        const stats = await lstat(filePath)

        if (stats.isSymbolicLink()) {
            // Resolve symlink and check target is within vault
            const realPath = await realpath(filePath)
            return realPath.startsWith(resolvedVault + '/') || realPath === resolvedVault
        }

        return filePath.startsWith(resolvedVault + '/') || filePath === resolvedVault
    } catch {
        return false
    }
}

export async function globInVault(vaultPath: string, input: GlobInput): Promise<GlobOutput> {
    const { pattern, path: basePath = '' } = input

    // Validate base path
    const absoluteBasePath = validatePath(vaultPath, basePath)

    // Run glob
    const matches = await fg(pattern, {
        cwd: absoluteBasePath,
        dot: false, // Exclude hidden files
        ignore: ['**/node_modules/**', '**/.git/**'],
        absolute: true,
        followSymbolicLinks: false, // Don't follow symlinks
    })

    // Get stats for each file
    const files: FileMatch[] = []
    for (const match of matches) {
        try {
            // Security check: ensure file is within vault (handle symlinks)
            if (!(await isPathSafe(vaultPath, match))) {
                continue
            }

            const stats = await stat(match)
            if (stats.isFile()) {
                // Calculate path relative to vault root
                const relativePath = relative(vaultPath, match)
                files.push({
                    path: relativePath,
                    modified_at: stats.mtime.toISOString(),
                    size: stats.size,
                })
            }
        } catch {
            // Skip files that can't be stat'd
        }
    }

    // Sort by modified_at descending (most recent first)
    files.sort((a, b) => {
        return new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime()
    })

    return { files }
}
