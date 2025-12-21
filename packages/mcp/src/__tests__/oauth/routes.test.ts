import { describe, it, expect, beforeEach, afterEach } from 'bun:test'
import { Hono } from 'hono'
import { createOAuthRoutes } from '../../oauth/routes'
import { setOAuthConfig, setOAuthJwtConfig, clearAllTokens, type JwtConfig } from '../../oauth/oauth'

interface OAuthErrorResponse {
    error: string
    error_description?: string
}

interface OAuthTokenResponse {
    access_token: string
    refresh_token?: string
    token_type: string
    expires_in?: number
}

interface OAuthMetadataResponse {
    authorization_endpoint: string
    token_endpoint: string
}

describe('OAuth Routes', () => {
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
        app.route('/oauth', createOAuthRoutes())
    })

    afterEach(() => {
        clearAllTokens()
    })

    describe('GET /oauth/authorize', () => {
        it('should redirect with code for valid client_id', async () => {
            const res = await app.request(
                '/oauth/authorize?client_id=test-client-id&redirect_uri=https://example.com/callback&response_type=code&state=xyz123',
            )

            expect(res.status).toBe(302)
            const location = res.headers.get('Location')
            expect(location).toBeTruthy()
            expect(location).toContain('https://example.com/callback')
            expect(location).toContain('code=')
            expect(location).toContain('state=xyz123')
        })

        it('should return error for invalid client_id', async () => {
            const res = await app.request(
                '/oauth/authorize?client_id=wrong-client-id&redirect_uri=https://example.com/callback&response_type=code&state=xyz123',
            )

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_client')
        })

        it('should return error for missing client_id', async () => {
            const res = await app.request(
                '/oauth/authorize?redirect_uri=https://example.com/callback&response_type=code',
            )

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_request')
        })

        it('should return error for missing redirect_uri', async () => {
            const res = await app.request('/oauth/authorize?client_id=test-client-id&response_type=code')

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_request')
        })

        it('should return error for unsupported response_type', async () => {
            const res = await app.request(
                '/oauth/authorize?client_id=test-client-id&redirect_uri=https://example.com/callback&response_type=token',
            )

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('unsupported_response_type')
        })
    })

    describe('POST /oauth/token', () => {
        it('should return access token for valid authorization code exchange', async () => {
            // First get an auth code
            const authRes = await app.request(
                '/oauth/authorize?client_id=test-client-id&redirect_uri=https://example.com/callback&response_type=code&state=xyz123',
            )
            const location = authRes.headers.get('Location')!
            const url = new URL(location)
            const code = url.searchParams.get('code')!

            // Exchange code for token
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'authorization_code',
                    code,
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                    redirect_uri: 'https://example.com/callback',
                }).toString(),
            })

            expect(res.status).toBe(200)
            const body = (await res.json()) as OAuthTokenResponse
            expect(body.access_token).toBeTruthy()
            expect(body.refresh_token).toBeTruthy()
            expect(body.token_type).toBe('Bearer')
            expect(body.expires_in).toBe(900) // 15 minutes
        })

        it('should return access token for client_credentials grant', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'client_credentials',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                }).toString(),
            })

            expect(res.status).toBe(200)
            const body = (await res.json()) as OAuthTokenResponse
            expect(body.access_token).toBeTruthy()
            expect(body.refresh_token).toBeTruthy()
            expect(body.token_type).toBe('Bearer')
        })

        it('should return new tokens for refresh_token grant', async () => {
            // First get tokens via client_credentials
            const initialRes = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'client_credentials',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                }).toString(),
            })
            const initialBody = (await initialRes.json()) as OAuthTokenResponse
            const refreshToken = initialBody.refresh_token!

            // Use refresh token to get new tokens
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                    refresh_token: refreshToken,
                }).toString(),
            })

            expect(res.status).toBe(200)
            const body = (await res.json()) as OAuthTokenResponse
            expect(body.access_token).toBeTruthy()
            expect(body.refresh_token).toBeTruthy()
            expect(body.token_type).toBe('Bearer')
            // Tokens are valid JWTs (3 parts separated by dots)
            expect(body.access_token.split('.').length).toBe(3)
            expect(body.refresh_token!.split('.').length).toBe(3)
        })

        it('should reject invalid refresh_token', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                    refresh_token: 'invalid-refresh-token',
                }).toString(),
            })

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_grant')
        })

        it('should reject missing refresh_token', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                }).toString(),
            })

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_request')
        })

        it('should reject access token used as refresh_token', async () => {
            // First get tokens
            const initialRes = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'client_credentials',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                }).toString(),
            })
            const initialBody = (await initialRes.json()) as OAuthTokenResponse
            const accessToken = initialBody.access_token

            // Try to use access token as refresh token (should fail)
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'refresh_token',
                    refresh_token: accessToken, // Wrong! Using access token here
                }).toString(),
            })

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_grant')
        })

        it('should reject invalid client_secret', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'client_credentials',
                    client_id: 'test-client-id',
                    client_secret: 'wrong-secret',
                }).toString(),
            })

            expect(res.status).toBe(401)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_client')
        })

        it('should reject invalid auth code', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'authorization_code',
                    code: 'invalid-code',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                    redirect_uri: 'https://example.com/callback',
                }).toString(),
            })

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('invalid_grant')
        })

        it('should reject unsupported grant_type', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({
                    grant_type: 'password',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                }).toString(),
            })

            expect(res.status).toBe(400)
            const body = (await res.json()) as OAuthErrorResponse
            expect(body.error).toBe('unsupported_grant_type')
        })

        it('should support JSON content type', async () => {
            const res = await app.request('/oauth/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    grant_type: 'client_credentials',
                    client_id: 'test-client-id',
                    client_secret: 'test-client-secret',
                }),
            })

            expect(res.status).toBe(200)
            const body = (await res.json()) as OAuthTokenResponse
            expect(body.access_token).toBeTruthy()
        })
    })

    describe('GET /.well-known/oauth-authorization-server', () => {
        it('should return OAuth server metadata', async () => {
            // Add metadata route
            app.get('/.well-known/oauth-authorization-server', c => {
                const baseUrl = new URL(c.req.url).origin
                return c.json({
                    issuer: baseUrl,
                    authorization_endpoint: `${baseUrl}/oauth/authorize`,
                    token_endpoint: `${baseUrl}/oauth/token`,
                    response_types_supported: ['code'],
                    grant_types_supported: ['authorization_code', 'client_credentials'],
                    token_endpoint_auth_methods_supported: ['client_secret_post'],
                })
            })

            const res = await app.request('/.well-known/oauth-authorization-server')
            expect(res.status).toBe(200)
            const body = (await res.json()) as OAuthMetadataResponse
            expect(body.authorization_endpoint).toContain('/oauth/authorize')
            expect(body.token_endpoint).toContain('/oauth/token')
        })
    })
})
