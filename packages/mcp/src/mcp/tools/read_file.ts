/**
 * read_file tool - Read a file's contents with optional line range
 */

import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { ReadFileInput, ReadFileOutput } from '../types.js'

/**
 * Format line number with padding (matching cat -n format)
 */
function formatLineNumber(lineNum: number, maxDigits: number): string {
    const numStr = lineNum.toString()
    const padding = ' '.repeat(Math.max(0, maxDigits - numStr.length + 5))
    return `${padding}${numStr}\t`
}

/**
 * Validate that a path stays within the vault
 */
export function validatePath(vaultPath: string, filePath: string): string {
    const resolved = resolve(vaultPath, filePath)
    if (!resolved.startsWith(resolve(vaultPath))) {
        throw new Error('Path traversal not allowed')
    }
    return resolved
}

export async function readFileFromVault(vaultPath: string, input: ReadFileInput): Promise<ReadFileOutput> {
    const { file_path, offset = 1, limit = 2000 } = input

    // Validate path
    const absolutePath = validatePath(vaultPath, file_path)

    // Read file
    let content: string
    try {
        content = await readFile(absolutePath, 'utf-8')
    } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') {
            throw new Error(`File not found: ${file_path}`)
        }
        if (err.code === 'EISDIR') {
            throw new Error(`Path is a directory: ${file_path}`)
        }
        throw error
    }

    // Split into lines
    const allLines = content.split('\n')
    const totalLines = allLines.length

    // Apply offset and limit (offset is 1-indexed)
    const startIndex = Math.max(0, offset - 1)
    const endIndex = Math.min(allLines.length, startIndex + limit)
    const selectedLines = allLines.slice(startIndex, endIndex)
    const truncated = endIndex < allLines.length

    // Calculate max digits for line numbers
    const maxLineNum = startIndex + selectedLines.length
    const maxDigits = maxLineNum.toString().length

    // Format with line numbers (cat -n style)
    const formattedContent = selectedLines
        .map((line, idx) => {
            const lineNum = startIndex + idx + 1
            // Truncate long lines
            const truncatedLine = line.length > 2000 ? line.slice(0, 2000) + '...' : line
            return `${formatLineNumber(lineNum, maxDigits)}${truncatedLine}`
        })
        .join('\n')

    return {
        content: formattedContent,
        total_lines: totalLines,
        truncated,
    }
}
