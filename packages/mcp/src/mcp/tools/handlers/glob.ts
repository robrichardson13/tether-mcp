/**
 * glob tool handler
 */

import { z } from 'zod/v4'
import { globInVault } from '../glob.js'
import type { ToolDefinition } from './types.js'

interface GlobArgs {
    pattern: string
    path?: string
    limit?: number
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
    handler: vaultManager => async args => {
        try {
            await vaultManager.pullIfStale()

            const result = await globInVault(vaultManager.path, {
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
