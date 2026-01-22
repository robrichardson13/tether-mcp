/**
 * grep tool - Search file contents using regex
 * Aligned with Claude Code's Grep tool implementation
 */

import { readFile, stat } from 'node:fs/promises'
import { relative } from 'node:path'
import fg from 'fast-glob'
import { validatePath } from './read_file.js'
import type { GrepInput, GrepOutput, GrepContentMatch, GrepFileMatch, GrepCountMatch } from '../types.js'
import {
    DEFAULT_HEAD_LIMIT,
    DEFAULT_MAX_CHARS,
    MAX_MATCHES,
    estimateTokens,
    isPathSafe,
    getGlobFromType,
    findMatchesInFile,
    parseInlineFlags,
} from './grep-utils.js'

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

    const absoluteBasePath = validatePath(vaultPath, basePath)

    // Parse inline flags from pattern (e.g., (?i)anthropic -> case insensitive search for "anthropic")
    const parsed = parseInlineFlags(pattern)
    const effectivePattern = parsed.pattern
    const effectiveCaseInsensitive = case_insensitive || parsed.caseInsensitive
    const effectiveMultiline = multiline || parsed.multiline

    let regex: RegExp
    try {
        let flags = effectiveCaseInsensitive ? 'gi' : 'g'
        if (effectiveMultiline) {
            flags += 's'
        }
        regex = new RegExp(effectivePattern, flags)
    } catch {
        throw new Error(`Invalid regex pattern: ${pattern}`)
    }

    let files: string[]
    let pathIsFile = false

    try {
        const pathStat = await stat(absoluteBasePath)
        pathIsFile = pathStat.isFile()
    } catch {
        // Path doesn't exist, let the existing logic handle it
    }

    if (pathIsFile) {
        files = [absoluteBasePath]
    } else {
        let fileFilter = '**/*'
        if (globPattern) {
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

        files = await fg(fileFilter, {
            cwd: absoluteBasePath,
            dot: true,
            ignore: ['**/node_modules/**', '**/.git/**', '**/*.{png,jpg,jpeg,gif,pdf,zip,tar,gz}'],
            absolute: true,
            followSymbolicLinks: false,
        })
    }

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
            if (!(await isPathSafe(vaultPath, filePath))) continue

            try {
                const content = await readFile(filePath, 'utf-8')
                regex.lastIndex = 0

                if (regex.test(content)) {
                    totalMatchCount++

                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        continue
                    }

                    const relativePath = relative(vaultPath, filePath)
                    const entryLength = relativePath.length + 1

                    if (currentChars + entryLength > max_chars && matches.length > 0) {
                        truncatedByChars = true
                        truncated = true
                        continue
                    }

                    matches.push({ file: relativePath })
                    currentChars += entryLength
                }
            } catch {
                // Skip files that can't be read
            }
        }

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
            if (!(await isPathSafe(vaultPath, filePath))) continue

            try {
                const content = await readFile(filePath, 'utf-8')
                const lines = content.split('\n')
                let count = 0

                for (const line of lines) {
                    regex.lastIndex = 0
                    if (regex.test(line)) count++
                }

                if (count > 0) {
                    totalFilesWithMatches++
                    totalMatchCount += count

                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        continue
                    }

                    const relativePath = relative(vaultPath, filePath)
                    const entryText = `${relativePath}:${count}`
                    const entryLength = entryText.length + 1

                    if (currentChars + entryLength > max_chars && matches.length > 0) {
                        truncatedByChars = true
                        truncated = true
                        continue
                    }

                    matches.push({ file: relativePath, count })
                    currentChars += entryLength
                }
            } catch {
                // Skip files that can't be read
            }
        }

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
        if (!(await isPathSafe(vaultPath, filePath))) continue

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
                totalLineMatches += lineMatches.filter(m => m.isMatch).length

                for (const lineMatch of lineMatches) {
                    if (matches.length >= effectiveLimit) {
                        truncated = true
                        break
                    }

                    const entryText = `${relativePath}:${lineMatch.lineNumber}:${lineMatch.content}`
                    const entryLength = entryText.length + 1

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

                if (truncated || truncatedByChars) break
            }
        } catch {
            // Skip files that can't be read
        }
    }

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
