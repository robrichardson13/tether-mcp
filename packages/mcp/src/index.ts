/**
 * Tether MCP Server - Entry point
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { StreamableHTTPTransport } from '@hono/mcp'
import { createStorageProviderFromEnv } from './vault/index.js'
import type { StorageProvider } from './storage/types.js'
import { createMcpServer } from './mcp/index.js'
import {
    createOAuthRoutes,
    oauthMiddleware,
    initOAuth,
    isOAuthEnabled,
    isBearerTokenEnabled,
    registerOAuthWellKnownEndpoints,
} from './oauth/index.js'
import { printStartupBanner } from './startup.js'

const app = new Hono()

app.use('*', logger())
app.use('*', cors())

const oauthEnabled = isOAuthEnabled()
const bearerTokenEnabled = isBearerTokenEnabled()

if (oauthEnabled) {
    initOAuth()
    console.log('[auth] OAuth authentication enabled with JWT refresh tokens')
    app.route('/oauth', createOAuthRoutes())
    registerOAuthWellKnownEndpoints(app)
}

if (bearerTokenEnabled) {
    console.log('[auth] Static bearer token authentication enabled (MCP_AUTH_TOKEN)')
}

if (oauthEnabled || bearerTokenEnabled) {
    app.use('/mcp', oauthMiddleware())
} else {
    console.log('[auth] No authentication configured - MCP endpoint is public')
}

app.get('/health', c => c.json({ status: 'ok', service: 'tether-mcp' }))

let storageProvider: StorageProvider | null = null
let initializationPromise: Promise<StorageProvider> | null = null

async function getStorageProvider(): Promise<StorageProvider> {
    if (storageProvider) return storageProvider
    if (initializationPromise) return initializationPromise

    initializationPromise = (async () => {
        const provider = createStorageProviderFromEnv()
        await provider.initialize()
        storageProvider = provider
        return provider
    })()

    return initializationPromise
}

app.all('/mcp', async c => {
    if (c.req.method === 'GET') {
        return c.json({
            name: 'tether',
            version: '0.1.0',
            description: 'Remote MCP server for Obsidian vault access via GitHub',
        })
    }

    try {
        const provider = await getStorageProvider()
        const mcpServer = createMcpServer(provider)
        await provider.onSessionConnect()
        const transport = new StreamableHTTPTransport()
        await mcpServer.connect(transport)
        return transport.handleRequest(c)
    } catch (error) {
        console.error('[mcp] Error handling request:', error)
        return c.json({ jsonrpc: '2.0', error: { code: -32603, message: (error as Error).message }, id: null }, 500)
    }
})

const port = parseInt(process.env.PORT || '3000', 10)

printStartupBanner(oauthEnabled, bearerTokenEnabled)

getStorageProvider()
    .then(() => console.log(`[server] Listening on port ${port}`))
    .catch(err => {
        console.error('[server] Failed to initialize storage:', err)
        process.exit(1)
    })

export default { port, fetch: app.fetch }
