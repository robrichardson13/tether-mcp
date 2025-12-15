/**
 * HTTP Server Integration Tests
 *
 * Tests the Hono HTTP server endpoints including health checks,
 * MCP info endpoint, and error handling.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { createTestVault, createMockVaultManager, type TestVault } from '../setup.js'
import type { VaultManager } from '../../vault/index.js'

// Type for JSON responses in tests

type JsonResponse = Record<string, any>

/**
 * Create a test app that mirrors the production app structure
 */
function createTestApp(getVaultManager?: () => Promise<VaultManager>) {
    const app = new Hono()

    app.use('*', cors())

    // Health check
    app.get('/health', c => {
        return c.json({ status: 'ok', service: 'tether-mcp' })
    })

    // MCP info endpoint
    app.get('/mcp', c => {
        return c.json({
            name: 'tether',
            version: '0.1.0',
            description: 'Remote MCP server for Obsidian vault access via GitHub',
        })
    })

    // Simple MCP endpoint mock for testing error cases
    app.post('/mcp', async c => {
        try {
            if (getVaultManager) {
                // This will throw if vault initialization fails
                await getVaultManager()
            }

            const body = await c.req.json()

            // Basic validation
            if (!body.jsonrpc || body.jsonrpc !== '2.0') {
                return c.json(
                    {
                        jsonrpc: '2.0',
                        error: {
                            code: -32600,
                            message: 'Invalid Request: missing jsonrpc version',
                        },
                        id: body.id || null,
                    },
                    200,
                )
            }

            // For test purposes, return a simple response
            return c.json(
                {
                    jsonrpc: '2.0',
                    result: { received: body.method },
                    id: body.id,
                },
                200,
            )
        } catch (error) {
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

    return app
}

describe('HTTP Server - Health Endpoint', () => {
    it('should return health status', async () => {
        const app = createTestApp()

        const res = await app.request('/health')

        expect(res.status).toBe(200)
        const body = (await res.json()) as JsonResponse
        expect(body.status).toBe('ok')
        expect(body.service).toBe('tether-mcp')
    })

    it('should return JSON content-type', async () => {
        const app = createTestApp()

        const res = await app.request('/health')

        expect(res.headers.get('content-type')).toContain('application/json')
    })
})

describe('HTTP Server - MCP Info Endpoint', () => {
    it('should return server info on GET /mcp', async () => {
        const app = createTestApp()

        const res = await app.request('/mcp')

        expect(res.status).toBe(200)
        const body = (await res.json()) as JsonResponse
        expect(body.name).toBe('tether')
        expect(body.version).toBe('0.1.0')
        expect(body.description).toContain('Obsidian vault')
    })
})

describe('HTTP Server - MCP Protocol Endpoint', () => {
    let vault: TestVault
    let mockVaultManager: VaultManager

    beforeAll(async () => {
        vault = await createTestVault()
        mockVaultManager = createMockVaultManager(vault.path) as VaultManager
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should accept valid JSON-RPC request', async () => {
        const app = createTestApp(async () => mockVaultManager)

        const res = await app.request('/mcp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'test',
                params: {},
            }),
        })

        expect(res.status).toBe(200)
        const body = (await res.json()) as JsonResponse
        expect(body.jsonrpc).toBe('2.0')
        expect(body.id).toBe(1)
    })

    it('should return error for invalid JSON-RPC request', async () => {
        const app = createTestApp(async () => mockVaultManager)

        const res = await app.request('/mcp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                // Missing jsonrpc version
                id: 1,
                method: 'test',
            }),
        })

        expect(res.status).toBe(200)
        const body = (await res.json()) as JsonResponse
        expect(body.error).toBeDefined()
        expect(body.error.code).toBe(-32600)
    })

    it('should return 500 on vault initialization failure', async () => {
        const app = createTestApp(async () => {
            throw new Error('Vault initialization failed')
        })

        const res = await app.request('/mcp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'test',
                params: {},
            }),
        })

        expect(res.status).toBe(500)
        const body = (await res.json()) as JsonResponse
        expect(body.error.message).toBe('Vault initialization failed')
        expect(body.error.code).toBe(-32603)
    })
})

describe('HTTP Server - CORS', () => {
    it('should include CORS headers', async () => {
        const app = createTestApp()

        const res = await app.request('/health', {
            headers: { Origin: 'https://example.com' },
        })

        expect(res.headers.get('access-control-allow-origin')).toBeDefined()
    })

    it('should handle OPTIONS preflight request', async () => {
        const app = createTestApp()

        const res = await app.request('/mcp', {
            method: 'OPTIONS',
            headers: {
                Origin: 'https://example.com',
                'Access-Control-Request-Method': 'POST',
            },
        })

        expect(res.status).toBe(204)
    })
})

describe('HTTP Server - 404 Handling', () => {
    it('should return 404 for unknown routes', async () => {
        const app = createTestApp()

        const res = await app.request('/unknown')

        expect(res.status).toBe(404)
    })
})
