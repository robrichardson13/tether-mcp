/**
 * grep tool - Search file contents using regex
 */

import { readFile, realpath, lstat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GrepInput, GrepOutput, GrepMatch } from '../types.js'

const MAX_MATCHES = 100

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

export async function grepInVault(vaultPath: string, input: GrepInput): Promise<GrepOutput> {
    const { pattern, path: basePath = '', include = '**/*', ignore_case = false, context_lines = 0 } = input

    // Validate base path
    const absoluteBasePath = validatePath(vaultPath, basePath)

    // Create regex
    let regex: RegExp
    try {
        regex = new RegExp(pattern, ignore_case ? 'gi' : 'g')
    } catch {
        throw new Error(`Invalid regex pattern: ${pattern}`)
    }

    // Find files to search
    const files = await fg(include, {
        cwd: absoluteBasePath,
        dot: false,
        ignore: ['**/node_modules/**', '**/.git/**', '**/*.{png,jpg,jpeg,gif,pdf,zip,tar,gz}'],
        absolute: true,
        followSymbolicLinks: false, // Don't follow symlinks during glob
    })

    const matches: GrepMatch[] = []
    let truncated = false

    for (const filePath of files) {
        if (matches.length >= MAX_MATCHES) {
            truncated = true
            break
        }

        // Security check: ensure file is within vault (handle symlinks)
        if (!(await isPathSafe(vaultPath, filePath))) {
            continue
        }

        try {
            const content = await readFile(filePath, 'utf-8')
            const lines = content.split('\n')

            for (let i = 0; i < lines.length; i++) {
                if (matches.length >= MAX_MATCHES) {
                    truncated = true
                    break
                }

                const line = lines[i]
                // Reset regex lastIndex for each line
                regex.lastIndex = 0

                if (regex.test(line)) {
                    // Get context lines
                    let matchContent = line

                    if (context_lines > 0) {
                        const contextStart = Math.max(0, i - context_lines)
                        const contextEnd = Math.min(lines.length - 1, i + context_lines)
                        const contextSlice = lines.slice(contextStart, contextEnd + 1)
                        matchContent = contextSlice.join('\n')
                    }

                    const relativePath = relative(vaultPath, filePath)
                    matches.push({
                        file: relativePath,
                        line_number: i + 1,
                        content: matchContent,
                    })
                }
            }
        } catch {
            // Skip files that can't be read (binary, etc.)
        }
    }

    return {
        matches,
        truncated,
    }
}
