/**
 * write_file tool handler
 */

import { z } from 'zod/v4'
import { writeFileToVault } from '../write_file.js'
import type { ToolDefinition } from './types.js'

interface WriteFileArgs {
    file_path: string
    content: string
}

export const writeFileTool: ToolDefinition<WriteFileArgs> = {
    name: 'write_file',
    config: {
        description:
            'Create a new file or completely overwrite an existing file in the vault. Changes are persisted and synchronized.',
        inputSchema: {
            file_path: z.string().describe('Path relative to vault root'),
            content: z.string().describe('Complete file content to write'),
        },
        annotations: {
            title: 'Write File',
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            await writeFileToVault(storageProvider, {
                file_path: args.file_path,
                content: args.content,
            })

            return {
                content: [{ type: 'text' as const, text: 'File written successfully.' }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
