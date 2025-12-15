/**
 * grep tool - Search file contents using regex
 */

import { readFile } from 'node:fs/promises'
import { relative } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GrepInput, GrepOutput, GrepMatch } from '../types.js'

const MAX_MATCHES = 100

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
    })

    const matches: GrepMatch[] = []
    let truncated = false

    for (const filePath of files) {
        if (matches.length >= MAX_MATCHES) {
            truncated = true
            break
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
