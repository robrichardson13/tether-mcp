/**
 * read_file tool handler
 */

import { z } from 'zod/v4'
import { readFileFromVault } from '../read_file.js'
import type { ToolDefinition } from './types.js'

interface ReadFileArgs {
    file_path: string
    offset?: number
    limit?: number
    max_chars?: number
}

export const readFileTool: ToolDefinition<ReadFileArgs> = {
    name: 'read_file',
    config: {
        description:
            'Read a file from the vault with optional line range. Returns content with line numbers and metadata about truncation.',
        inputSchema: {
            file_path: z.string().describe("Path relative to vault root, e.g., 'notes/project.md'"),
            offset: z.number().optional().describe('Starting line number (1-indexed, default: 1)'),
            limit: z.number().optional().describe('Maximum number of lines to return (default: 2000)'),
            max_chars: z.number().optional().describe('Maximum characters in response (default: 100000, ~25k tokens)'),
        },
        annotations: {
            title: 'Read File',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            await storageProvider.syncIfStale()

            const result = await readFileFromVault(storageProvider.path, {
                file_path: args.file_path,
                offset: args.offset,
                limit: args.limit,
                max_chars: args.max_chars,
            })

            const metadataLine = `[${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens, ${result.total_lines} total lines]`
            const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''

            return {
                content: [{ type: 'text' as const, text: result.content + truncatedNote + `\n\n${metadataLine}` }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
