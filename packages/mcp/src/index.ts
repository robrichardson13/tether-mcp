/**
 * Tether MCP Server - Entry point
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { StreamableHTTPTransport } from '@hono/mcp'
import { createVaultManagerFromEnv, VaultManager } from './vault/index.js'
import { createMcpServer } from './mcp/index.js'
import {
    createOAuthRoutes,
    oauthMiddleware,
    setOAuthConfig,
    getOAuthConfigFromEnv,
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
    setOAuthConfig(getOAuthConfigFromEnv())
    console.log('[auth] OAuth authentication enabled')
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

let vaultManager: VaultManager | null = null
let initializationPromise: Promise<VaultManager> | null = null

async function getVaultManager(): Promise<VaultManager> {
    if (vaultManager) return vaultManager
    if (initializationPromise) return initializationPromise

    initializationPromise = (async () => {
        const manager = createVaultManagerFromEnv()
        await manager.initialize()
        vaultManager = manager
        return manager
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
        const vault = await getVaultManager()
        const mcpServer = createMcpServer(vault)
        await vault.onSessionConnect()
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

getVaultManager()
    .then(() => console.log(`[server] Listening on port ${port}`))
    .catch(err => {
        console.error('[server] Failed to initialize vault:', err)
        process.exit(1)
    })

export default { port, fetch: app.fetch }
