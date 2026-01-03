/**
 * Type definitions for MCP tool handlers
 */

import type { StorageProvider } from '../../../storage/types.js'

export interface ToolConfig {
    description: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    inputSchema: any
    annotations?: {
        title?: string
        readOnlyHint?: boolean
        destructiveHint?: boolean
        idempotentHint?: boolean
        openWorldHint?: boolean
    }
}

export interface ToolResult {
    [x: string]: unknown
    isError?: boolean
    content: Array<{
        type: 'text'
        text: string
    }>
}

export interface ToolDefinition<TArgs = unknown> {
    name: string
    config: ToolConfig
    handler: (storageProvider: StorageProvider) => (args: TArgs) => Promise<ToolResult>
}
