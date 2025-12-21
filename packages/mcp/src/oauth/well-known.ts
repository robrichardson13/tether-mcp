/**
 * OAuth well-known endpoints setup
 */

import type { Hono } from 'hono'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getBaseUrl(c: any): string {
    const proto = c.req.header('x-forwarded-proto') || 'http'
    const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost'
    return `${proto}://${host}`
}

export function registerOAuthWellKnownEndpoints(app: Hono): void {
    // OAuth server metadata endpoint (RFC 8414)
    app.get('/.well-known/oauth-authorization-server', c => {
        const baseUrl = getBaseUrl(c)
        console.log('[oauth] Authorization server metadata requested, baseUrl:', baseUrl)
        return c.json({
            issuer: baseUrl,
            authorization_endpoint: `${baseUrl}/oauth/authorize`,
            token_endpoint: `${baseUrl}/oauth/token`,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'client_credentials', 'refresh_token'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['client_secret_post'],
        })
    })

    // Protected resource metadata endpoint (RFC 9728)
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
