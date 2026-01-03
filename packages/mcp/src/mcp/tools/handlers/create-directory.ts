/**
 * create_directory tool handler
 */

import { z } from 'zod/v4'
import { createDirectoryInVault } from '../create_directory.js'
import type { ToolDefinition } from './types.js'

interface CreateDirectoryArgs {
    path: string
}

export const createDirectoryTool: ToolDefinition<CreateDirectoryArgs> = {
    name: 'create_directory',
    config: {
        description:
            'Create a new directory in the vault. Creates parent directories if needed (like mkdir -p). Succeeds silently if directory already exists.',
        inputSchema: {
            path: z.string().describe('Directory path relative to vault root'),
        },
        annotations: {
            title: 'Create Directory',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            const result = await createDirectoryInVault(storageProvider, {
                path: args.path,
            })

            return {
                content: [{ type: 'text' as const, text: `Directory created: ${result.path}` }],
            }
        } catch (error) {
            return {
                isError: true,
                content: [{ type: 'text' as const, text: (error as Error).message }],
            }
        }
    },
}
