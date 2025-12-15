import type { Context, Next } from 'hono'
import { validateAccessToken } from './oauth'

/**
 * Get the correct base URL (handles proxy/ngrok)
 */
function getBaseUrl(c: Context): string {
    const proto = c.req.header('x-forwarded-proto') || 'http'
    const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost'
    return `${proto}://${host}`
}

/**
 * Build WWW-Authenticate header per RFC 9728 (OAuth Protected Resource Metadata)
 * This tells clients where to find authorization server info
 */
function buildWwwAuthenticateHeader(c: Context): string {
    const baseUrl = getBaseUrl(c)
    const resourceMetadataUrl = `${baseUrl}/.well-known/oauth-protected-resource`
    return `Bearer resource_metadata="${resourceMetadataUrl}"`
}

/**
 * OAuth middleware that validates Bearer tokens
 *
 * Protects routes by requiring a valid access token in the Authorization header.
 * Supports OPTIONS requests without auth for CORS preflight.
 */
export function oauthMiddleware() {
    return async (c: Context, next: Next) => {
        // Allow OPTIONS requests through for CORS preflight
        if (c.req.method === 'OPTIONS') {
            return next()
        }

        const authHeader = c.req.header('Authorization')
        const wwwAuth = buildWwwAuthenticateHeader(c)

        // Check for Authorization header
        if (!authHeader) {
            console.log('[oauth] middleware: no Authorization header')
            c.res.headers.set('WWW-Authenticate', wwwAuth)
            return c.json(
                {
                    error: 'unauthorized',
                    error_description: 'Authorization header is required',
                },
                401,
            )
        }

        // Check for Bearer scheme
        if (!authHeader.startsWith('Bearer ')) {
            console.log('[oauth] middleware: not Bearer auth')
            c.res.headers.set('WWW-Authenticate', wwwAuth)
            return c.json(
                {
                    error: 'unauthorized',
                    error_description: 'Bearer authentication required',
                },
                401,
            )
        }

        // Validate the token
        if (!validateAccessToken(authHeader)) {
            console.log('[oauth] middleware: invalid token')
            c.res.headers.set('WWW-Authenticate', `${wwwAuth}, error="invalid_token"`)
            return c.json(
                {
                    error: 'invalid_token',
                    error_description: 'Invalid or expired access token',
                },
                401,
            )
        }

        // Token is valid, proceed
        console.log('[oauth] middleware: token valid, proceeding')
        return next()
    }
}
