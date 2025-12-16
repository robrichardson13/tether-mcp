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
const MAX_MATCHES = DEFAULT_HEAD_LIMIT // Fallback when head_limit is explicitly 0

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
            fileFilter = globPattern
        } else if (fileType) {
            const typeGlob = getGlobFromType(fileType)
            if (typeGlob) {
                fileFilter = typeGlob
            }
        }

        // Find files to search
        files = await fg(fileFilter, {
            cwd: absoluteBasePath,
            dot: false,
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

        for (const filePath of files) {
            if (matches.length >= effectiveLimit) {
                truncated = true
                break
            }

            if (!(await isPathSafe(vaultPath, filePath))) {
                continue
            }

            try {
                const content = await readFile(filePath, 'utf-8')
                regex.lastIndex = 0

                if (regex.test(content)) {
                    const relativePath = relative(vaultPath, filePath)
                    matches.push({ file: relativePath })
                }
            } catch {
                // Skip files that can't be read
            }
        }

        return { matches, truncated, output_mode }
    }

    if (output_mode === 'count') {
        const matches: GrepCountMatch[] = []

        for (const filePath of files) {
            if (matches.length >= effectiveLimit) {
                truncated = true
                break
            }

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
                    const relativePath = relative(vaultPath, filePath)
                    matches.push({ file: relativePath, count })
                }
            } catch {
                // Skip files that can't be read
            }
        }

        return { matches, truncated, output_mode }
    }

    // output_mode === 'content'
    const matches: GrepContentMatch[] = []

    for (const filePath of files) {
        if (matches.length >= effectiveLimit) {
            truncated = true
            break
        }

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

                for (const lineMatch of lineMatches) {
                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        break
                    }

                    matches.push({
                        file: relativePath,
                        line_number: lineMatch.lineNumber,
                        content: lineMatch.content,
                        is_context: !lineMatch.isMatch,
                    })
                }
            }
        } catch {
            // Skip files that can't be read
        }
    }

    return { matches, truncated, output_mode }
}
