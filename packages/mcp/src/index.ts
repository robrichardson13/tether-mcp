/**
 * Tether MCP Server - Entry point
 *
 * A remote MCP server that gives Claude Mobile read/write access
 * to your Obsidian vault via GitHub.
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createVaultManagerFromEnv, VaultManager } from './vault/index.js'
import { createMcpServer } from './mcp/index.js'

const app = new Hono()

// Middleware
app.use('*', logger())
app.use('*', cors())

// Health check
app.get('/health', c => {
    return c.json({ status: 'ok', service: 'tether-mcp' })
})

// Global vault manager instance with initialization locking
let vaultManager: VaultManager | null = null
let initializationPromise: Promise<VaultManager> | null = null

async function getVaultManager(): Promise<VaultManager> {
    // Return cached instance if already initialized
    if (vaultManager) {
        return vaultManager
    }

    // If initialization is in progress, wait for it
    if (initializationPromise) {
        return initializationPromise
    }

    // Start initialization and cache the promise to prevent races
    initializationPromise = (async () => {
        const manager = createVaultManagerFromEnv()
        await manager.initialize()
        vaultManager = manager
        return manager
    })()

    return initializationPromise
}

/**
 * Create a mock IncomingMessage from Hono's request
 */
function createMockRequest(c: {
    req: { header: (name: string) => string | undefined; method: string; url: string }
}): IncomingMessage {
    const socket = new Socket()
    const req = new IncomingMessage(socket)

    // Set headers from Hono request
    req.headers = {
        'content-type': c.req.header('content-type') || 'application/json',
        accept: c.req.header('accept') || 'application/json',
    }
    req.method = c.req.method
    req.url = new URL(c.req.url).pathname

    return req
}

interface MockResponse extends ServerResponse {
    _body: string
    _statusCode: number
}

/**
 * Create a mock ServerResponse that captures the response
 */
function createMockResponse(): MockResponse {
    const socket = new Socket()
    const res = new ServerResponse(new IncomingMessage(socket)) as MockResponse

    res._body = ''
    res._statusCode = 200

    // Override write to capture body
    res.write = function (this: MockResponse, chunk: unknown): boolean {
        if (typeof chunk === 'string') {
            this._body += chunk
        } else if (Buffer.isBuffer(chunk)) {
            this._body += chunk.toString()
        }
        return true
    } as MockResponse['write']

    // Override end to capture final body
    res.end = function (this: MockResponse, chunk?: unknown): MockResponse {
        if (chunk) {
            if (typeof chunk === 'string') {
                this._body += chunk
            } else if (Buffer.isBuffer(chunk)) {
                this._body += chunk.toString()
            }
        }
        return this
    } as MockResponse['end']

    // Override writeHead to capture status
    res.writeHead = function (this: MockResponse, statusCode: number): MockResponse {
        this._statusCode = statusCode
        return this
    } as MockResponse['writeHead']

    return res
}

// MCP endpoint - Streamable HTTP transport
app.post('/mcp', async c => {
    try {
        const vault = await getVaultManager()
        const mcpServer = createMcpServer(vault)

        // Sync on session connect
        await vault.onSessionConnect()

        // Create transport for this request with JSON response mode
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined, // Stateless for MVP
            enableJsonResponse: true, // Use JSON responses instead of SSE
        })

        // Connect the server to the transport
        await mcpServer.connect(transport)

        // Create mock Node.js request/response objects
        const mockReq = createMockRequest(c)
        const mockRes = createMockResponse()

        // Get the parsed body
        const body = await c.req.json()

        // Handle the request
        await transport.handleRequest(mockReq, mockRes, body)

        // Parse and return the response
        if (mockRes._body) {
            try {
                const jsonResponse = JSON.parse(mockRes._body)
                return c.json(jsonResponse, mockRes._statusCode as 200)
            } catch {
                return c.text(mockRes._body, mockRes._statusCode as 200)
            }
        }

        return c.json({ jsonrpc: '2.0', result: {}, id: null })
    } catch (error) {
        console.error('[mcp] Error handling request:', error)
        return c.json(
            {
                jsonrpc: '2.0',
                error: {
                    code: -32603,
                    message: (error as Error).message,
                },
                id: null,
            },
            500,
        )
    }
})

// MCP endpoint for GET (capability discovery)
app.get('/mcp', c => {
    return c.json({
        name: 'tether',
        version: '0.1.0',
        description: 'Remote MCP server for Obsidian vault access via GitHub',
    })
})

// Start server
const port = parseInt(process.env.PORT || '3000', 10)

console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   Tether MCP Server                                        ║
║   Remote Obsidian vault access for Claude Mobile           ║
║                                                            ║
║   Endpoints:                                               ║
║   - POST /mcp     MCP protocol endpoint                    ║
║   - GET  /mcp     Server info                              ║
║   - GET  /health  Health check                             ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
`)

// Initialize vault on startup
getVaultManager()
    .then(() => {
        console.log(`[server] Listening on port ${port}`)
    })
    .catch(err => {
        console.error('[server] Failed to initialize vault:', err)
        process.exit(1)
    })

export default {
    port,
    fetch: app.fetch,
}
