/**
 * glob tool handler
 */

import { z } from 'zod/v4'
import { globInVault } from '../glob.js'
import type { ToolDefinition } from './types.js'
import type { MultiVaultManager } from '../../../vault/multi-manager.js'
import type { FileMatch } from '../../types.js'

interface GlobArgs {
    pattern: string
    path?: string
    limit?: number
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

export const globTool: ToolDefinition<GlobArgs> = {
    name: 'glob',
    config: {
        description:
            'Find files matching a glob pattern. Results are sorted by modification time (most recent first). Limited to prevent context overflow.',
        inputSchema: {
            pattern: z.string().describe("Glob pattern, e.g., '**/*.md' for all markdown files"),
            path: z.string().optional().describe('Base directory to search from (default: vault root)'),
            limit: z.number().optional().describe('Maximum files to return (default: 100)'),
        },
        annotations: {
            title: 'Glob',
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
            const limit = args.limit || 100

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
                            const result = await globInVault(manager.path, {
                                pattern: args.pattern,
                                limit: limit, // Get limit from each repo, we'll merge and re-limit
                            })
                            // Prefix paths with repo name
                            return result.files.map(file => ({
                                ...file,
                                path: `${repoName}/${file.path}`,
                            }))
                        } catch {
                            // Log but don't fail the entire search
                            console.warn(`[glob] Failed to search in ${repoName}`)
                            return []
                        }
                    })

                    const results = await Promise.allSettled(searchPromises)
                    let allFiles: FileMatch[] = []

                    for (const result of results) {
                        if (result.status === 'fulfilled') {
                            allFiles.push(...result.value)
                        }
                    }

                    // Sort by modification time (most recent first)
                    allFiles.sort((a, b) => {
                        return new Date(b.modified_at).getTime() - new Date(a.modified_at).getTime()
                    })

                    // Apply limit
                    const totalCount = allFiles.length
                    const truncated = totalCount > limit
                    if (truncated) {
                        allFiles = allFiles.slice(0, limit)
                    }

                    const formatted = allFiles
                        .map(file => `${file.path} (${file.size} bytes, ${file.modified_at})`)
                        .join('\n')

                    const suggestion = truncated
                        ? `Found ${totalCount} files, showing ${allFiles.length}. Use a more specific pattern or path to narrow results.`
                        : undefined
                    const truncatedNote = suggestion ? `\n\n${suggestion}` : ''
                    const metadataLine = `[${allFiles.length} files, ${formatted.length} chars, ~${estimateTokens(formatted.length)} tokens]`

                    return {
                        content: [
                            {
                                type: 'text' as const,
                                text: (formatted || '(no matches)') + truncatedNote + `\n\n${metadataLine}`,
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
                const result = await globInVault(route.manager.path, {
                    pattern: args.pattern,
                    path: route.relativePath,
                    limit: args.limit,
                })

                // Prefix paths with repo name
                const formatted = result.files
                    .map(file => `${route.repoName}/${file.path} (${file.size} bytes, ${file.modified_at})`)
                    .join('\n')

                const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
                const metadataLine = `[${result.files.length} files, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens]`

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
            const result = await globInVault(storageProvider.path, {
                pattern: args.pattern,
                path: args.path,
                limit: args.limit,
            })

            const formatted = result.files
                .map(file => `${file.path} (${file.size} bytes, ${file.modified_at})`)
                .join('\n')

            const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
            const metadataLine = `[${result.files.length} files, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens]`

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
