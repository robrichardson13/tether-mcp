/**
 * move_file tool handler
 */

import { z } from 'zod/v4'
import { moveFileInVault } from '../move_file.js'
import type { ToolDefinition } from './types.js'
import type { MoveCapableProvider } from '../../../storage/types.js'

interface MoveFileArgs {
    source_path: string
    destination_path: string
}

export const moveFileTool: ToolDefinition<MoveFileArgs> = {
    name: 'move_file',
    config: {
        description:
            'Move or rename a file or directory within the vault. For directories, all contents are moved recursively. Fails if destination exists or destination directory does not exist.',
        inputSchema: {
            source_path: z.string().describe('Current path relative to vault root (file or directory)'),
            destination_path: z.string().describe('New path relative to vault root'),
        },
        annotations: {
            title: 'Move File',
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            // Both VaultManager and MultiVaultManager implement MoveCapableProvider
            const result = await moveFileInVault(storageProvider as MoveCapableProvider, {
                source_path: args.source_path,
                destination_path: args.destination_path,
            })

            return {
                content: [
                    {
                        type: 'text' as const,
                        text: `Moved ${result.source_path} to ${result.destination_path}`,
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
