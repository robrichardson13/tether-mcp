/**
 * list_directory tool handler
 */

import { z } from 'zod/v4'
import { listDirectoryInVault } from '../list_directory.js'
import type { ToolDefinition } from './types.js'
import type { MultiVaultManager } from '../../../vault/multi-manager.js'
import type { DirectoryEntry } from '../../types.js'

interface ListDirectoryArgs {
    path?: string
    recursive?: boolean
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

export const listDirectoryTool: ToolDefinition<ListDirectoryArgs> = {
    name: 'list_directory',
    config: {
        description: 'List files and folders in a directory. Returns names, types, paths, and metadata.',
        inputSchema: {
            path: z.string().optional().describe('Directory path relative to vault root (default: vault root)'),
            recursive: z.boolean().optional().describe('Include subdirectories recursively (default: false)'),
        },
        annotations: {
            title: 'List Directory',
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

            // Multi-repo mode handling
            if (isMultiVaultManager(storageProvider)) {
                // If path is empty (virtual root), list repo folders
                if (!normalizedPath) {
                    const repoNames = storageProvider.getRepoNames()

                    // If recursive, list all contents of all repos
                    if (args.recursive) {
                        const allEntries: string[] = []

                        for (const repoName of repoNames) {
                            const route = storageProvider.routePath(repoName)
                            if (!route.manager) continue

                            // Add repo folder itself
                            allEntries.push(`[dir] ${repoName}`)

                            // List repo contents recursively
                            const result = await listDirectoryInVault(route.manager.path, {
                                path: '',
                                recursive: true,
                            })

                            // Prefix all entries with repo name
                            for (const entry of result.entries) {
                                const typeIndicator = entry.type === 'directory' ? '[dir]' : '[file]'
                                const size = entry.size !== undefined ? ` (${entry.size} bytes)` : ''
                                const fullPath = `${repoName}/${entry.path}`
                                allEntries.push(`${typeIndicator} ${fullPath}${size}`)
                            }
                        }

                        return {
                            content: [{ type: 'text' as const, text: allEntries.join('\n') || '(no repositories)' }],
                        }
                    }

                    // Non-recursive: just list repo folders
                    const entries: DirectoryEntry[] = repoNames.map(name => ({
                        name,
                        type: 'directory' as const,
                        path: name,
                        modified_at: new Date().toISOString(),
                    }))

                    const formatted = entries.map(entry => `[dir] ${entry.path}`).join('\n')

                    return {
                        content: [{ type: 'text' as const, text: formatted || '(no repositories)' }],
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

                // List within the specific repo
                const result = await listDirectoryInVault(route.manager.path, {
                    path: route.relativePath,
                    recursive: args.recursive,
                })

                // Prefix paths with repo name
                const formatted = result.entries
                    .map(entry => {
                        const typeIndicator = entry.type === 'directory' ? '[dir]' : '[file]'
                        const size = entry.size !== undefined ? ` (${entry.size} bytes)` : ''
                        const fullPath = `${route.repoName}/${entry.path}`
                        return `${typeIndicator} ${fullPath}${size}`
                    })
                    .join('\n')

                return {
                    content: [{ type: 'text' as const, text: formatted || '(empty directory)' }],
                }
            }

            // Single-repo mode (existing behavior)
            const result = await listDirectoryInVault(storageProvider.path, {
                path: args.path,
                recursive: args.recursive,
            })

            const formatted = result.entries
                .map(entry => {
                    const typeIndicator = entry.type === 'directory' ? '[dir]' : '[file]'
                    const size = entry.size !== undefined ? ` (${entry.size} bytes)` : ''
                    return `${typeIndicator} ${entry.path}${size}`
                })
                .join('\n')

            return {
                content: [{ type: 'text' as const, text: formatted || '(empty directory)' }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
