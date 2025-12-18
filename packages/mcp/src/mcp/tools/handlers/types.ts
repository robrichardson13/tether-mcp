/**
 * Type definitions for MCP tool handlers
 */

import type { VaultManager } from '../../../vault/index.js'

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
    handler: (vaultManager: VaultManager) => (args: TArgs) => Promise<ToolResult>
}
