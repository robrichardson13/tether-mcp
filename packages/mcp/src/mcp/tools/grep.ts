/**
 * grep tool - Search file contents using regex
 * Aligned with Claude Code's Grep tool implementation
 */

import { readFile, realpath, lstat, stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GrepInput, GrepOutput, GrepContentMatch, GrepFileMatch, GrepCountMatch } from '../types.js'

const DEFAULT_HEAD_LIMIT = 100
const DEFAULT_MAX_CHARS = 30000 // ~7.5k tokens
const MAX_MATCHES = DEFAULT_HEAD_LIMIT // Fallback when head_limit is explicitly 0

/**
 * Estimate tokens from character count (rough approximation)
 */
function estimateTokens(chars: number): number {
    return Math.ceil(chars / 4)
}

// Common file type to extension mappings (similar to ripgrep --type)
const FILE_TYPE_EXTENSIONS: Record<string, string[]> = {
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

/**
 * Build glob pattern from type parameter
 */
function getGlobFromType(type: string): string | undefined {
    const extensions = FILE_TYPE_EXTENSIONS[type.toLowerCase()]
    if (!extensions) {
        return undefined
    }
    if (extensions.length === 1) {
        return `**/*.${extensions[0]}`
    }
    return `**/*.{${extensions.join(',')}}`
}

interface LineMatch {
    lineNumber: number
    content: string
    isMatch: boolean
}

/**
 * Find matches in a file with context lines
 */
function findMatchesInFile(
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
        // For multiline mode, search across all lines joined
        const content = lines.join('\n')
        regex.lastIndex = 0
        let match
        while ((match = regex.exec(content)) !== null) {
            // Find which line(s) this match spans
            const beforeMatch = content.substring(0, match.index)
            const startLine = (beforeMatch.match(/\n/g) || []).length
            const matchContent = match[0]
            const matchLines = (matchContent.match(/\n/g) || []).length
            const endLine = startLine + matchLines

            // Mark all lines in the match
            for (let i = startLine; i <= endLine; i++) {
                matchedLines.add(i)
            }

            // Mark context lines
            for (let i = Math.max(0, startLine - contextBefore); i < startLine; i++) {
                if (!matchedLines.has(i)) contextLines.add(i)
            }
            for (let i = endLine + 1; i <= Math.min(lines.length - 1, endLine + contextAfter); i++) {
                if (!matchedLines.has(i)) contextLines.add(i)
            }

            // Prevent infinite loops on zero-length matches
            if (match[0].length === 0) {
                regex.lastIndex++
            }
        }
    } else {
        // Standard line-by-line search
        for (let i = 0; i < lines.length; i++) {
            regex.lastIndex = 0
            if (regex.test(lines[i])) {
                matchedLines.add(i)

                // Mark context lines
                for (let j = Math.max(0, i - contextBefore); j < i; j++) {
                    if (!matchedLines.has(j)) contextLines.add(j)
                }
                for (let j = i + 1; j <= Math.min(lines.length - 1, i + contextAfter); j++) {
                    if (!matchedLines.has(j)) contextLines.add(j)
                }
            }
        }
    }

    // Build result array with all relevant lines in order
    const allRelevantLines = new Set([...matchedLines, ...contextLines])
    const sortedLines = Array.from(allRelevantLines).sort((a, b) => a - b)

    for (const lineNum of sortedLines) {
        results.push({
            lineNumber: lineNum + 1, // 1-indexed
            content: lines[lineNum],
            isMatch: matchedLines.has(lineNum),
        })
    }

    return results
}

export async function grepInVault(vaultPath: string, input: GrepInput): Promise<GrepOutput> {
    const {
        pattern,
        path: basePath = '',
        glob: globPattern,
        type: fileType,
        output_mode = 'files_with_matches',
        case_insensitive = false,
        context_after = 0,
        context_before = 0,
        context = 0,
        multiline = false,
        head_limit = DEFAULT_HEAD_LIMIT,
        max_chars = DEFAULT_MAX_CHARS,
    } = input

    // Validate base path
    const absoluteBasePath = validatePath(vaultPath, basePath)

    // Create regex
    let regex: RegExp
    try {
        let flags = case_insensitive ? 'gi' : 'g'
        if (multiline) {
            flags += 's' // dotall mode for multiline
        }
        regex = new RegExp(pattern, flags)
    } catch {
        throw new Error(`Invalid regex pattern: ${pattern}`)
    }

    // Check if path is a file or directory
    let files: string[]
    let pathIsFile = false

    try {
        const pathStat = await stat(absoluteBasePath)
        pathIsFile = pathStat.isFile()
    } catch {
        // Path doesn't exist, let the existing logic handle it
    }

    if (pathIsFile) {
        // Path is a specific file - search only that file
        files = [absoluteBasePath]
    } else {
        // Path is a directory - use fast-glob to find files
        // Determine file filter pattern
        let fileFilter = '**/*'
        if (globPattern) {
            // Make glob recursive by default to match Claude Code behavior
            // *.md -> **/*.md, but **/*.md stays as-is
            if (!globPattern.includes('**/') && !globPattern.startsWith('/')) {
                fileFilter = `**/${globPattern}`
            } else {
                fileFilter = globPattern
            }
        } else if (fileType) {
            const typeGlob = getGlobFromType(fileType)
            if (typeGlob) {
                fileFilter = typeGlob
            }
        }

        // Find files to search
        files = await fg(fileFilter, {
            cwd: absoluteBasePath,
            dot: true, // Include hidden directories like .obsidian to match Claude Code
            ignore: ['**/node_modules/**', '**/.git/**', '**/*.{png,jpg,jpeg,gif,pdf,zip,tar,gz}'],
            absolute: true,
            followSymbolicLinks: false,
        })
    }

    // Calculate effective context
    const effectiveContextBefore = context > 0 ? context : context_before
    const effectiveContextAfter = context > 0 ? context : context_after

    let truncated = false
    const effectiveLimit = head_limit > 0 ? head_limit : MAX_MATCHES

    if (output_mode === 'files_with_matches') {
        const matches: GrepFileMatch[] = []
        let totalMatchCount = 0
        let currentChars = 0
        let truncatedByChars = false

        for (const filePath of files) {
            if (!(await isPathSafe(vaultPath, filePath))) {
                continue
            }

            try {
                const content = await readFile(filePath, 'utf-8')
                regex.lastIndex = 0

                if (regex.test(content)) {
                    totalMatchCount++

                    // Check if we've hit the entry limit
                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        continue // Keep counting total matches
                    }

                    const relativePath = relative(vaultPath, filePath)
                    const entryLength = relativePath.length + 1 // +1 for newline

                    // Check character limit
                    if (currentChars + entryLength > max_chars && matches.length > 0) {
                        truncatedByChars = true
                        truncated = true
                        continue // Keep counting total matches
                    }

                    matches.push({ file: relativePath })
                    currentChars += entryLength
                }
            } catch {
                // Skip files that can't be read
            }
        }

        // Calculate output size for metadata
        const outputText = matches.map(m => m.file).join('\n')
        const suggestion =
            truncated && totalMatchCount > matches.length
                ? `Found ${totalMatchCount} matching files, showing ${matches.length}. Narrow your search pattern for more specific results.`
                : undefined

        return {
            matches,
            truncated: truncated || truncatedByChars,
            output_mode,
            total_matches: totalMatchCount,
            metadata: {
                chars: outputText.length,
                estimated_tokens: estimateTokens(outputText.length),
                truncated: truncated || truncatedByChars,
                total_available: totalMatchCount,
                suggestion,
            },
        }
    }

    if (output_mode === 'count') {
        const matches: GrepCountMatch[] = []
        let totalFilesWithMatches = 0
        let totalMatchCount = 0
        let currentChars = 0
        let truncatedByChars = false

        for (const filePath of files) {
            if (!(await isPathSafe(vaultPath, filePath))) {
                continue
            }

            try {
                const content = await readFile(filePath, 'utf-8')
                const lines = content.split('\n')
                let count = 0

                for (const line of lines) {
                    regex.lastIndex = 0
                    if (regex.test(line)) {
                        count++
                    }
                }

                if (count > 0) {
                    totalFilesWithMatches++
                    totalMatchCount += count

                    // Check if we've hit the entry limit
                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        continue // Keep counting totals
                    }

                    const relativePath = relative(vaultPath, filePath)
                    const entryText = `${relativePath}:${count}`
                    const entryLength = entryText.length + 1 // +1 for newline

                    // Check character limit
                    if (currentChars + entryLength > max_chars && matches.length > 0) {
                        truncatedByChars = true
                        truncated = true
                        continue // Keep counting totals
                    }

                    matches.push({ file: relativePath, count })
                    currentChars += entryLength
                }
            } catch {
                // Skip files that can't be read
            }
        }

        // Calculate output size for metadata
        const outputText = matches.map(m => `${m.file}:${m.count}`).join('\n')
        const suggestion =
            truncated && totalFilesWithMatches > matches.length
                ? `Found matches in ${totalFilesWithMatches} files (${totalMatchCount} total matches), showing ${matches.length} files. Narrow your search pattern for more specific results.`
                : undefined

        return {
            matches,
            truncated: truncated || truncatedByChars,
            output_mode,
            total_matches: totalMatchCount,
            metadata: {
                chars: outputText.length,
                estimated_tokens: estimateTokens(outputText.length),
                truncated: truncated || truncatedByChars,
                total_available: totalFilesWithMatches,
                suggestion,
            },
        }
    }

    // output_mode === 'content'
    const matches: GrepContentMatch[] = []
    let totalLineMatches = 0
    let currentChars = 0
    let truncatedByChars = false

    for (const filePath of files) {
        if (!(await isPathSafe(vaultPath, filePath))) {
            continue
        }

        try {
            const content = await readFile(filePath, 'utf-8')
            const lines = content.split('\n')
            const lineMatches = findMatchesInFile(
                lines,
                regex,
                effectiveContextBefore,
                effectiveContextAfter,
                multiline,
            )

            if (lineMatches.length > 0) {
                const relativePath = relative(vaultPath, filePath)
                // Count only actual matches, not context lines
                totalLineMatches += lineMatches.filter(m => m.isMatch).length

                for (const lineMatch of lineMatches) {
                    // Check if we've hit the entry limit
                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        break
                    }

                    // Estimate entry size for char limit
                    const entryText = `${relativePath}:${lineMatch.lineNumber}:${lineMatch.content}`
                    const entryLength = entryText.length + 1 // +1 for newline

                    // Check character limit
                    if (currentChars + entryLength > max_chars && matches.length > 0) {
                        truncatedByChars = true
                        truncated = true
                        break
                    }

                    matches.push({
                        file: relativePath,
                        line_number: lineMatch.lineNumber,
                        content: lineMatch.content,
                        is_context: !lineMatch.isMatch,
                    })
                    currentChars += entryLength
                }

                // If we've truncated, stop processing more files
                if (truncated || truncatedByChars) {
                    break
                }
            }
        } catch {
            // Skip files that can't be read
        }
    }

    // Build suggestion for truncated results
    const suggestion =
        truncated && totalLineMatches > matches.filter(m => !m.is_context).length
            ? `Results truncated. Found at least ${totalLineMatches} matches. Narrow your search pattern or use files_with_matches mode first.`
            : undefined

    return {
        matches,
        truncated: truncated || truncatedByChars,
        output_mode,
        total_matches: totalLineMatches,
        metadata: {
            chars: currentChars,
            estimated_tokens: estimateTokens(currentChars),
            truncated: truncated || truncatedByChars,
            total_available: totalLineMatches,
            suggestion,
        },
    }
}
