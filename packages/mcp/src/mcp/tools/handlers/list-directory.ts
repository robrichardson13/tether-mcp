/**
 * list_directory tool handler
 */

import { z } from 'zod/v4'
import { listDirectoryInVault } from '../list_directory.js'
import type { ToolDefinition } from './types.js'

interface ListDirectoryArgs {
    path?: string
    recursive?: boolean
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
    handler: vaultManager => async args => {
        try {
            await vaultManager.pullIfStale()

            const result = await listDirectoryInVault(vaultManager.path, {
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
