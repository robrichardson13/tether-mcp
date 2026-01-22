/**
 * grep tool handler
 */

import { z } from 'zod/v4'
import { grepInVault } from '../grep.js'
import type { ToolDefinition } from './types.js'
import type { MultiVaultManager } from '../../../vault/multi-manager.js'
import type { GrepOutput, GrepFileMatch, GrepCountMatch, GrepContentMatch } from '../../types.js'

interface GrepArgs {
    pattern: string
    path?: string
    output_mode?: 'content' | 'files_with_matches' | 'count'
    glob?: string
    type?: string
    case_insensitive?: boolean
    show_line_numbers?: boolean
    context_after?: number
    context_before?: number
    context?: number
    multiline?: boolean
    head_limit?: number
    max_chars?: number
}

/**
 * Check if the storage provider is a MultiVaultManager
 */
function isMultiVaultManager(provider: unknown): provider is MultiVaultManager {
    return (
        typeof provider === 'object' &&
        provider !== null &&
        'getRepoNames' in provider &&
        typeof (provider as MultiVaultManager).getRepoNames === 'function'
    )
}

/**
 * Estimate tokens from character count
 */
function estimateTokens(chars: number): number {
    return Math.ceil(chars / 4)
}

/**
 * Format grep results for display
 */
function formatGrepResult(result: GrepOutput, showLineNumbers: boolean, prefix: string = ''): string {
    if (result.output_mode === 'files_with_matches') {
        const matches = result.matches as GrepFileMatch[]
        return matches.map(m => (prefix ? `${prefix}/${m.file}` : m.file)).join('\n')
    } else if (result.output_mode === 'count') {
        const matches = result.matches as GrepCountMatch[]
        return matches.map(m => `${prefix ? `${prefix}/${m.file}` : m.file}:${m.count}`).join('\n')
    } else {
        const matches = result.matches as GrepContentMatch[]
        let lastFile = ''
        const lines: string[] = []

        for (const match of matches) {
            const file = prefix ? `${prefix}/${match.file}` : match.file
            if (lastFile && lastFile !== file && lines.length > 0) {
                lines.push('--')
            }
            lastFile = file

            const separator = match.is_context ? '-' : ':'
            if (showLineNumbers) {
                lines.push(`${file}${separator}${match.line_number}${separator}${match.content}`)
            } else {
                lines.push(`${file}${separator}${match.content}`)
            }
        }

        return lines.join('\n')
    }
}

export const grepTool: ToolDefinition<GrepArgs> = {
    name: 'grep',
    config: {
        description:
            'Search file contents using regular expressions. Default output shows only file paths (files_with_matches mode). Use output_mode: "content" to show matching lines. Results are limited to prevent context overflow.',
        inputSchema: {
            pattern: z
                .string()
                .describe(
                    'Regular expression pattern to search for. Supports inline flags like (?i)pattern for case-insensitive matching.',
                ),
            path: z.string().optional().describe('File or directory to search in (default: vault root)'),
            output_mode: z
                .enum(['content', 'files_with_matches', 'count'])
                .optional()
                .describe(
                    'Output mode: "content" shows matching lines, "files_with_matches" shows file paths (default), "count" shows match counts',
                ),
            glob: z
                .string()
                .optional()
                .describe('Glob pattern to filter files (e.g., "*.js", "*.{ts,tsx}") - use **/ prefix for recursive'),
            type: z
                .string()
                .optional()
                .describe('File type to search (js, ts, py, rust, go, java, md, etc.) - more efficient than glob'),
            case_insensitive: z.boolean().optional().describe('Case insensitive search (-i flag, default: false)'),
            show_line_numbers: z
                .boolean()
                .optional()
                .describe('Show line numbers in output (-n flag, requires output_mode: "content", default: true)'),
            context_after: z
                .number()
                .optional()
                .describe('Number of lines to show after each match (-A flag, requires output_mode: "content")'),
            context_before: z
                .number()
                .optional()
                .describe('Number of lines to show before each match (-B flag, requires output_mode: "content")'),
            context: z
                .number()
                .optional()
                .describe(
                    'Number of lines to show before AND after each match (-C flag, requires output_mode: "content")',
                ),
            multiline: z
                .boolean()
                .optional()
                .describe('Enable multiline mode where patterns can span lines (default: false)'),
            head_limit: z.number().optional().describe('Limit output to first N lines/entries (default: 100)'),
            max_chars: z.number().optional().describe('Maximum characters in response (default: 30000, ~7.5k tokens)'),
        },
        annotations: {
            title: 'Grep',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            await storageProvider.syncIfStale()

            const path = args.path || ''
            const normalizedPath = path.replace(/^\/+|\/+$/g, '')
            const showLineNumbers = args.show_line_numbers !== false

            // Multi-repo mode handling
            if (isMultiVaultManager(storageProvider)) {
                // If path is empty, search across all repos
                if (!normalizedPath) {
                    const managers = storageProvider.getAllManagers()
                    const repoNames = storageProvider.getRepoNames()

                    // Search all repos in parallel
                    const searchPromises = managers.map(async (manager, index) => {
                        const repoName = repoNames[index]
                        try {
                            const result = await grepInVault(manager.path, {
                                pattern: args.pattern,
                                output_mode: args.output_mode,
                                glob: args.glob,
                                type: args.type,
                                case_insensitive: args.case_insensitive,
                                show_line_numbers: args.show_line_numbers,
                                context_after: args.context_after,
                                context_before: args.context_before,
                                context: args.context,
                                multiline: args.multiline,
                                head_limit: args.head_limit,
                                max_chars: args.max_chars,
                            })
                            return { repoName, result }
                        } catch {
                            console.warn(`[grep] Failed to search in ${repoName}`)
                            return null
                        }
                    })

                    const results = await Promise.allSettled(searchPromises)
                    const formattedParts: string[] = []
                    let totalMatches = 0
                    let totalChars = 0

                    for (const result of results) {
                        if (result.status === 'fulfilled' && result.value) {
                            const { repoName, result: grepResult } = result.value
                            const formatted = formatGrepResult(grepResult, showLineNumbers, repoName)
                            if (formatted) {
                                formattedParts.push(formatted)
                            }
                            totalMatches += grepResult.matches.length
                            totalChars += grepResult.metadata.chars
                        }
                    }

                    const formatted = formattedParts.join('\n')
                    const metadataLine = `[${totalMatches} results, ${totalChars} chars, ~${estimateTokens(totalChars)} tokens]`

                    return {
                        content: [
                            {
                                type: 'text' as const,
                                text: (formatted || '(no matches)') + `\n\n${metadataLine}`,
                            },
                        ],
                    }
                }

                // Route to specific repo
                const route = storageProvider.routePath(normalizedPath)

                if (!route.manager) {
                    const available = storageProvider.getRepoNames().join(', ')
                    return {
                        isError: true,
                        content: [
                            {
                                type: 'text' as const,
                                text: `Repository '${route.repoName}' not found. Available: ${available}`,
                            },
                        ],
                    }
                }

                // Search within specific repo
                const result = await grepInVault(route.manager.path, {
                    pattern: args.pattern,
                    path: route.relativePath,
                    output_mode: args.output_mode,
                    glob: args.glob,
                    type: args.type,
                    case_insensitive: args.case_insensitive,
                    show_line_numbers: args.show_line_numbers,
                    context_after: args.context_after,
                    context_before: args.context_before,
                    context: args.context,
                    multiline: args.multiline,
                    head_limit: args.head_limit,
                    max_chars: args.max_chars,
                })

                const formatted = formatGrepResult(result, showLineNumbers, route.repoName!)
                const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
                const metadataLine = `[${result.matches.length} results, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens${result.total_matches ? `, ${result.total_matches} total matches` : ''}]`

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: (formatted || '(no matches)') + truncatedNote + `\n\n${metadataLine}`,
                        },
                    ],
                }
            }

            // Single-repo mode (existing behavior)
            const result = await grepInVault(storageProvider.path, {
                pattern: args.pattern,
                path: args.path,
                output_mode: args.output_mode,
                glob: args.glob,
                type: args.type,
                case_insensitive: args.case_insensitive,
                show_line_numbers: args.show_line_numbers,
                context_after: args.context_after,
                context_before: args.context_before,
                context: args.context,
                multiline: args.multiline,
                head_limit: args.head_limit,
                max_chars: args.max_chars,
            })

            const formatted = formatGrepResult(result, showLineNumbers)
            const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
            const metadataLine = `[${result.matches.length} results, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens${result.total_matches ? `, ${result.total_matches} total matches` : ''}]`

            return {
                content: [
                    {
                        type: 'text' as const,
                        text: (formatted || '(no matches)') + truncatedNote + `\n\n${metadataLine}`,
                    },
                ],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
