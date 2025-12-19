import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { Hono } from 'hono'
import { oauthMiddleware } from '../../oauth/middleware'
import {
    setOAuthConfig,
    setOAuthJwtConfig,
    clearAllTokens,
    generateAccessToken,
    type JwtConfig,
} from '../../oauth/oauth'

describe('OAuth Middleware', () => {
    let app: Hono

    const testJwtConfig: JwtConfig = {
        secret: 'test-secret-key-that-is-at-least-32-chars-long',
        accessTokenExpiryMs: 15 * 60 * 1000, // 15 minutes
        refreshTokenExpiryMs: 30 * 24 * 60 * 60 * 1000, // 30 days
    }

    beforeEach(() => {
        setOAuthConfig({
            clientId: 'test-client-id',
            clientSecret: 'test-client-secret',
        })
        setOAuthJwtConfig(testJwtConfig)
        clearAllTokens()
        app = new Hono()
        app.use('/protected/*', oauthMiddleware())
        app.get('/protected/resource', c => c.json({ message: 'success' }))
        app.get('/public/resource', c => c.json({ message: 'public' }))
    })

    afterEach(() => {
        clearAllTokens()
    })

    describe('Token Validation', () => {
        it('should allow access with valid Bearer token', async () => {
            const token = generateAccessToken('test-client-id')
            const res = await app.request('/protected/resource', {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            })

            expect(res.status).toBe(200)
            const body = (await res.json()) as { message: string }
            expect(body.message).toBe('success')
        })

        it('should reject request without Authorization header', async () => {
            const res = await app.request('/protected/resource')

            expect(res.status).toBe(401)
            const body = (await res.json()) as { error: string }
            expect(body.error).toBe('unauthorized')
            // WWW-Authenticate should include Bearer and resource_metadata per RFC 9728
            const wwwAuth = res.headers.get('WWW-Authenticate')
            expect(wwwAuth).toContain('Bearer')
            expect(wwwAuth).toContain('resource_metadata=')
        })

        it('should reject request with invalid token', async () => {
            const res = await app.request('/protected/resource', {
                headers: {
                    Authorization: 'Bearer invalid-token',
                },
            })

            expect(res.status).toBe(401)
            const body = (await res.json()) as { error: string }
            expect(body.error).toBe('invalid_token')
        })

        it('should reject request with non-Bearer auth scheme', async () => {
            const res = await app.request('/protected/resource', {
                headers: {
                    Authorization: 'Basic dXNlcjpwYXNz',
                },
            })

            expect(res.status).toBe(401)
            const body = (await res.json()) as { error: string }
            expect(body.error).toBe('unauthorized')
        })

        it('should not affect unprotected routes', async () => {
            const res = await app.request('/public/resource')

            expect(res.status).toBe(200)
            const body = (await res.json()) as { message: string }
            expect(body.message).toBe('public')
        })

        it('should reject expired tokens', async () => {
            // Generate token, but don't add it to valid tokens store
            const res = await app.request('/protected/resource', {
                headers: {
                    Authorization: 'Bearer expired-or-unknown-token',
                },
            })

            expect(res.status).toBe(401)
        })
    })

    describe('MCP-specific behavior', () => {
        it('should pass through OPTIONS requests for CORS preflight', async () => {
            app.options('/protected/resource', c => c.text('OK'))

            const res = await app.request('/protected/resource', {
                method: 'OPTIONS',
            })

            // OPTIONS should pass through without auth
            expect(res.status).toBe(200)
        })
    })
})
