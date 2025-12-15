import type { Context, Next } from 'hono'
import { validateAccessToken } from './oauth'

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

        // Check for Authorization header
        if (!authHeader) {
            c.res.headers.set('WWW-Authenticate', 'Bearer')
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
            c.res.headers.set('WWW-Authenticate', 'Bearer')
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
            return c.json(
                {
                    error: 'invalid_token',
                    error_description: 'Invalid or expired access token',
                },
                401,
            )
        }

        // Token is valid, proceed
        return next()
    }
}
