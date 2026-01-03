/**
 * edit_file tool handler
 */

import { z } from 'zod/v4'
import { editFileInVault } from '../edit_file.js'
import type { ToolDefinition } from './types.js'

interface EditFileArgs {
    file_path: string
    old_string: string
    new_string: string
    replace_all?: boolean
}

export const editFileTool: ToolDefinition<EditFileArgs> = {
    name: 'edit_file',
    config: {
        description:
            'Perform surgical string replacement within a file. The old_string must be unique unless replace_all is true. Changes are persisted and synchronized.',
        inputSchema: {
            file_path: z.string().describe('Path relative to vault root'),
            old_string: z.string().describe('Exact text to find and replace'),
            new_string: z.string().describe('Text to replace with'),
            replace_all: z
                .boolean()
                .optional()
                .describe('Replace all occurrences (default: false, requires unique match)'),
        },
        annotations: {
            title: 'Edit File',
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            const result = await editFileInVault(storageProvider, {
                file_path: args.file_path,
                old_string: args.old_string,
                new_string: args.new_string,
                replace_all: args.replace_all,
            })

            return {
                content: [{ type: 'text' as const, text: `Made ${result.replacements} replacement(s).` }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
