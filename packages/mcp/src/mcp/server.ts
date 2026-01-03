/**
 * MCP Server - Protocol handler with all tools registered
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { StorageProvider } from '../storage/types.js'
import { allTools } from './tools/handlers/index.js'

export function createMcpServer(storageProvider: StorageProvider): McpServer {
    const server = new McpServer({
        name: 'tether',
        version: '0.1.0',
    })

    // Register all tools
    for (const tool of allTools) {
        server.registerTool(
            tool.name,
            {
                description: tool.config.description,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                inputSchema: tool.config.inputSchema as any,
                annotations: tool.config.annotations,
            },
            tool.handler(storageProvider),
        )
    }

    return server
}
