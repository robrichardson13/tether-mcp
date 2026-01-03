/**
 * delete_file tool handler
 */

import { z } from 'zod/v4'
import { deleteFileFromVault } from '../delete_file.js'
import type { ToolDefinition } from './types.js'

interface DeleteFileArgs {
    file_path: string
}

export const deleteFileTool: ToolDefinition<DeleteFileArgs> = {
    name: 'delete_file',
    config: {
        description: 'Delete a file from the vault. Changes are persisted and synchronized.',
        inputSchema: {
            file_path: z.string().describe('Path relative to vault root'),
        },
        annotations: {
            title: 'Delete File',
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            await deleteFileFromVault(storageProvider, {
                file_path: args.file_path,
            })

            return {
                content: [{ type: 'text' as const, text: 'File deleted successfully.' }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
