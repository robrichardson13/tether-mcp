/**
 * copy_file tool handler
 */

import { z } from 'zod/v4'
import { copyFileInVault } from '../copy_file.js'
import type { ToolDefinition } from './types.js'
import type { CopyCapableProvider } from '../../../storage/types.js'

interface CopyFileArgs {
    source_path: string
    destination_path: string
}

export const copyFileTool: ToolDefinition<CopyFileArgs> = {
    name: 'copy_file',
    config: {
        description:
            'Copy a file or directory within the vault. For directories, all contents are copied recursively. The source remains unchanged. Fails if destination exists or destination directory does not exist.',
        inputSchema: {
            source_path: z.string().describe('Source path relative to vault root (file or directory)'),
            destination_path: z.string().describe('Destination path relative to vault root'),
        },
        annotations: {
            title: 'Copy File',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    },
    handler: storageProvider => async args => {
        try {
            // Both VaultManager and MultiVaultManager implement CopyCapableProvider
            const result = await copyFileInVault(storageProvider as CopyCapableProvider, {
                source_path: args.source_path,
                destination_path: args.destination_path,
            })

            return {
                content: [
                    {
                        type: 'text' as const,
                        text: `Copied ${result.source_path} to ${result.destination_path}`,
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
