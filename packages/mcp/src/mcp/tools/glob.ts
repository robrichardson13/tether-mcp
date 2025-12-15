/**
 * glob tool - Find files matching a glob pattern
 */

import { stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GlobInput, GlobOutput, FileMatch } from '../types.js'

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
    })

    // Get stats for each file
    const files: FileMatch[] = []
    for (const match of matches) {
        try {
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
