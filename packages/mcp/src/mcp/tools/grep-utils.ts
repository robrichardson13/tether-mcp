/**
 * Utility functions and constants for grep tool
 */

import { realpath, lstat } from 'node:fs/promises'
import { resolve } from 'node:path'

export const DEFAULT_HEAD_LIMIT = 100
export const DEFAULT_MAX_CHARS = 30000 // ~7.5k tokens
export const MAX_MATCHES = DEFAULT_HEAD_LIMIT // Fallback when head_limit is explicitly 0

/**
 * Estimate tokens from character count (rough approximation)
 */
export function estimateTokens(chars: number): number {
    return Math.ceil(chars / 4)
}

// Common file type to extension mappings (similar to ripgrep --type)
export const FILE_TYPE_EXTENSIONS: Record<string, string[]> = {
    js: ['js', 'mjs', 'cjs', 'jsx'],
    ts: ['ts', 'mts', 'cts', 'tsx'],
    py: ['py', 'pyi', 'pyw'],
    rust: ['rs'],
    go: ['go'],
    java: ['java'],
    c: ['c', 'h'],
    cpp: ['cpp', 'cc', 'cxx', 'c++', 'hpp', 'hh', 'hxx', 'h++', 'h'],
    md: ['md', 'markdown'],
    json: ['json'],
    yaml: ['yaml', 'yml'],
    html: ['html', 'htm'],
    css: ['css'],
    sql: ['sql'],
    sh: ['sh', 'bash', 'zsh'],
    rb: ['rb'],
    php: ['php'],
    swift: ['swift'],
    kotlin: ['kt', 'kts'],
}

/**
 * Check if a file path is safely within the vault (handles symlinks)
 */
export async function isPathSafe(vaultPath: string, filePath: string): Promise<boolean> {
    try {
        const resolvedVault = resolve(vaultPath)
        const stats = await lstat(filePath)

        if (stats.isSymbolicLink()) {
            const realPath = await realpath(filePath)
            return realPath.startsWith(resolvedVault + '/') || realPath === resolvedVault
        }

        return filePath.startsWith(resolvedVault + '/') || filePath === resolvedVault
    } catch {
        return false
    }
}

/**
 * Build glob pattern from type parameter
 */
export function getGlobFromType(type: string): string | undefined {
    const extensions = FILE_TYPE_EXTENSIONS[type.toLowerCase()]
    if (!extensions) {
        return undefined
    }
    if (extensions.length === 1) {
        return `**/*.${extensions[0]}`
    }
    return `**/*.{${extensions.join(',')}}`
}

export interface LineMatch {
    lineNumber: number
    content: string
    isMatch: boolean
}

export interface ParsedPattern {
    pattern: string
    caseInsensitive: boolean
    multiline: boolean
}

/**
 * Parse inline flags from regex patterns (e.g., (?i)pattern, (?im)pattern)
 * JavaScript's RegExp doesn't support inline flags, so we extract them and apply as flags
 *
 * Supported inline flags:
 * - (?i) - case insensitive
 * - (?m) - multiline (note: in JS this affects ^ and $, we map to 's' for dotall behavior)
 * - (?s) - dotall (. matches newlines)
 * - Can be combined: (?im), (?is), etc.
 */
export function parseInlineFlags(pattern: string): ParsedPattern {
    // Match inline flags at the start of the pattern: (?flags)
    const inlineFlagMatch = pattern.match(/^\(\?([imsu]+)\)(.*)$/s)

    if (!inlineFlagMatch) {
        return { pattern, caseInsensitive: false, multiline: false }
    }

    const flags = inlineFlagMatch[1]
    const cleanPattern = inlineFlagMatch[2]

    return {
        pattern: cleanPattern,
        caseInsensitive: flags.includes('i'),
        // 's' (dotall) and 'm' (multiline) both benefit from our multiline handling
        multiline: flags.includes('s') || flags.includes('m'),
    }
}

/**
 * Find matches in a file with context lines
 */
export function findMatchesInFile(
    lines: string[],
    regex: RegExp,
    contextBefore: number,
    contextAfter: number,
    multiline: boolean,
): LineMatch[] {
    const results: LineMatch[] = []
    const matchedLines = new Set<number>()
    const contextLines = new Set<number>()

    if (multiline) {
        const content = lines.join('\n')
        regex.lastIndex = 0
        let match
        while ((match = regex.exec(content)) !== null) {
            const beforeMatch = content.substring(0, match.index)
            const startLine = (beforeMatch.match(/\n/g) || []).length
            const matchContent = match[0]
            const matchLines = (matchContent.match(/\n/g) || []).length
            const endLine = startLine + matchLines

            for (let i = startLine; i <= endLine; i++) {
                matchedLines.add(i)
            }

            for (let i = Math.max(0, startLine - contextBefore); i < startLine; i++) {
                if (!matchedLines.has(i)) contextLines.add(i)
            }
            for (let i = endLine + 1; i <= Math.min(lines.length - 1, endLine + contextAfter); i++) {
                if (!matchedLines.has(i)) contextLines.add(i)
            }

            if (match[0].length === 0) {
                regex.lastIndex++
            }
        }
    } else {
        for (let i = 0; i < lines.length; i++) {
            regex.lastIndex = 0
            if (regex.test(lines[i])) {
                matchedLines.add(i)

                for (let j = Math.max(0, i - contextBefore); j < i; j++) {
                    if (!matchedLines.has(j)) contextLines.add(j)
                }
                for (let j = i + 1; j <= Math.min(lines.length - 1, i + contextAfter); j++) {
                    if (!matchedLines.has(j)) contextLines.add(j)
                }
            }
        }
    }

    const allRelevantLines = new Set([...matchedLines, ...contextLines])
    const sortedLines = Array.from(allRelevantLines).sort((a, b) => a - b)

    for (const lineNum of sortedLines) {
        results.push({
            lineNumber: lineNum + 1,
            content: lines[lineNum],
            isMatch: matchedLines.has(lineNum),
        })
    }

    return results
}
