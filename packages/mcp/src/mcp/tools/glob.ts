/**
 * glob tool - Find files matching a glob pattern
 */

import { stat, lstat, realpath } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GlobInput, GlobOutput, FileMatch } from '../types.js'

const DEFAULT_LIMIT = 100

/**
 * Estimate tokens from character count (rough approximation)
 */
function estimateTokens(chars: number): number {
    return Math.ceil(chars / 4)
}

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
    const { pattern, path: basePath = '', limit = DEFAULT_LIMIT } = input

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
    const allFiles: FileMatch[] = []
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
                allFiles.push({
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
    allFiles.sort((a, b) => {
        return new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime()
    })

    // Apply limit
    const totalCount = allFiles.length
    const truncated = totalCount > limit
    const files = truncated ? allFiles.slice(0, limit) : allFiles

    // Calculate output size for metadata
    const outputText = files.map(f => `${f.path} (${f.size} bytes, ${f.modified_at})`).join('\n')
    const suggestion = truncated
        ? `Found ${totalCount} files, showing ${files.length}. Use a more specific pattern to narrow results.`
        : undefined

    return {
        files,
        truncated,
        metadata: {
            chars: outputText.length,
            estimated_tokens: estimateTokens(outputText.length),
            truncated,
            total_available: totalCount,
            suggestion,
        },
    }
}
