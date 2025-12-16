/**
 * Tether MCP Server - Entry point
 *
 * A remote MCP server that gives Claude Mobile read/write access
 * to your Obsidian vault via GitHub.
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
} from './oauth/index.js'

const app = new Hono()

// Middleware
app.use('*', logger())
app.use('*', cors())

// Initialize authentication
const oauthEnabled = isOAuthEnabled()
const bearerTokenEnabled = isBearerTokenEnabled()
const authEnabled = oauthEnabled || bearerTokenEnabled

if (oauthEnabled) {
    setOAuthConfig(getOAuthConfigFromEnv())
    console.log('[auth] OAuth authentication enabled')

    // OAuth routes (public - handles auth flow)
    app.route('/oauth', createOAuthRoutes())

    // Helper to get the correct base URL (handles proxy/ngrok)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function getBaseUrl(c: any): string {
        // Check for forwarded protocol (ngrok, proxies)
        const proto = c.req.header('x-forwarded-proto') || 'http'
        const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost'
        return `${proto}://${host}`
    }

    // OAuth server metadata endpoint (RFC 8414)
    app.get('/.well-known/oauth-authorization-server', c => {
        const baseUrl = getBaseUrl(c)
        console.log('[oauth] Authorization server metadata requested, baseUrl:', baseUrl)
        return c.json({
            issuer: baseUrl,
            authorization_endpoint: `${baseUrl}/oauth/authorize`,
            token_endpoint: `${baseUrl}/oauth/token`,
            // registration_endpoint: `${baseUrl}/oauth/register`, // TODO: Enable when DCR is needed
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'client_credentials'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['client_secret_post'],
        })
    })

    // Protected resource metadata endpoint (RFC 9728)
    // This tells clients which authorization server protects the MCP resource
    // Support both path-specific and root URLs per spec
    app.get('/.well-known/oauth-protected-resource/mcp', c => {
        const baseUrl = getBaseUrl(c)
        console.log('[oauth] Protected resource metadata (path-specific) requested, baseUrl:', baseUrl)
        return c.json({
            resource: `${baseUrl}/mcp`,
            authorization_servers: [baseUrl],
        })
    })

    app.get('/.well-known/oauth-protected-resource', c => {
        const baseUrl = getBaseUrl(c)
        console.log('[oauth] Protected resource metadata requested, baseUrl:', baseUrl)
        return c.json({
            resource: `${baseUrl}/mcp`,
            authorization_servers: [baseUrl],
        })
    })
}

if (bearerTokenEnabled) {
    console.log('[auth] Static bearer token authentication enabled (MCP_AUTH_TOKEN)')
}

if (authEnabled) {
    // Protect MCP endpoint with auth middleware (validates OAuth tokens or static bearer token)
    app.use('/mcp', oauthMiddleware())
} else {
    console.log('[auth] No authentication configured - MCP endpoint is public')
}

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

// MCP endpoint - Streamable HTTP transport
app.all('/mcp', async c => {
    // Handle GET for capability discovery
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

        // Sync on session connect
        await vault.onSessionConnect()

        // Create transport and connect
        const transport = new StreamableHTTPTransport()
        await mcpServer.connect(transport)

        // Handle the request natively with Hono context
        return transport.handleRequest(c)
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

// Start server
const port = parseInt(process.env.PORT || '3000', 10)

const oauthEndpoints = oauthEnabled
    ? `║   - GET  /oauth/authorize    OAuth authorization             ║
║   - POST /oauth/token        Token exchange                   ║
║   - GET  /.well-known/oauth-authorization-server              ║
║   - GET  /.well-known/oauth-protected-resource                ║`
    : ''

// Build auth status string
const authModes: string[] = []
if (oauthEnabled) authModes.push('OAuth')
if (bearerTokenEnabled) authModes.push('Bearer Token')
const authStatus = authModes.length > 0 ? authModes.join(' + ') : 'NO AUTH (public)'

console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   Tether MCP Server                                        ║
║   Remote Obsidian vault access for Claude Mobile           ║
║                                                            ║
║   Auth: ${authStatus.padEnd(48)}║
║                                                            ║
║   Endpoints:                                               ║
║   - POST /mcp     MCP protocol endpoint                    ║
║   - GET  /mcp     Server info                              ║
║   - GET  /health  Health check                             ║
${oauthEndpoints}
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
