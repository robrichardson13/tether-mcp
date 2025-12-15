import { Hono } from 'hono'
import {
    generateAuthCode,
    validateAuthCode,
    validateClientCredentials,
    generateAccessToken,
    getAccessTokenExpiresIn,
} from './oauth'

/**
 * Create OAuth routes for authorization and token endpoints
 */
export function createOAuthRoutes(): Hono {
    const oauth = new Hono()

    /**
     * Authorization endpoint
     * GET /oauth/authorize
     *
     * Query params:
     * - client_id: The client identifier
     * - redirect_uri: Where to redirect after authorization
     * - response_type: Must be "code"
     * - state: Optional state parameter to prevent CSRF
     */
    oauth.get('/authorize', c => {
        const clientId = c.req.query('client_id')
        const redirectUri = c.req.query('redirect_uri')
        const responseType = c.req.query('response_type')
        const state = c.req.query('state')

        // Validate required parameters
        if (!clientId || !redirectUri) {
            return c.json(
                {
                    error: 'invalid_request',
                    error_description: 'Missing required parameters: client_id and redirect_uri',
                },
                400,
            )
        }

        // Only support authorization code flow
        if (responseType !== 'code') {
            return c.json(
                {
                    error: 'unsupported_response_type',
                    error_description: 'Only response_type=code is supported',
                },
                400,
            )
        }

        // Generate authorization code (validates client_id internally)
        const code = generateAuthCode(clientId, redirectUri)

        if (!code) {
            return c.json(
                {
                    error: 'invalid_client',
                    error_description: 'Invalid client_id',
                },
                400,
            )
        }

        // Build redirect URL with code
        const redirectUrl = new URL(redirectUri)
        redirectUrl.searchParams.set('code', code)
        if (state) {
            redirectUrl.searchParams.set('state', state)
        }

        return c.redirect(redirectUrl.toString(), 302)
    })

    /**
     * Token endpoint
     * POST /oauth/token
     *
     * Supports grant types:
     * - authorization_code: Exchange auth code for access token
     * - client_credentials: Direct token request with client credentials
     *
     * Body params (form-urlencoded or JSON):
     * - grant_type: "authorization_code" or "client_credentials"
     * - client_id: The client identifier
     * - client_secret: The client secret
     * - code: The authorization code (for authorization_code grant)
     * - redirect_uri: Must match the original redirect_uri (for authorization_code grant)
     */
    oauth.post('/token', async c => {
        let params: Record<string, string>

        const contentType = c.req.header('Content-Type') || ''

        if (contentType.includes('application/json')) {
            params = await c.req.json()
        } else {
            // Parse form-urlencoded body
            const text = await c.req.text()
            params = Object.fromEntries(new URLSearchParams(text))
        }

        const { grant_type, client_id, client_secret, code, redirect_uri } = params

        // Validate grant type
        if (grant_type !== 'authorization_code' && grant_type !== 'client_credentials') {
            return c.json(
                {
                    error: 'unsupported_grant_type',
                    error_description: 'Only authorization_code and client_credentials grants are supported',
                },
                400,
            )
        }

        // Validate client credentials
        if (!validateClientCredentials(client_id, client_secret)) {
            return c.json(
                {
                    error: 'invalid_client',
                    error_description: 'Invalid client credentials',
                },
                401,
            )
        }

        // For authorization_code grant, validate the code
        if (grant_type === 'authorization_code') {
            if (!code || !redirect_uri) {
                return c.json(
                    {
                        error: 'invalid_request',
                        error_description: 'Missing required parameters: code and redirect_uri',
                    },
                    400,
                )
            }

            if (!validateAuthCode(code, client_id, redirect_uri)) {
                return c.json(
                    {
                        error: 'invalid_grant',
                        error_description: 'Invalid or expired authorization code',
                    },
                    400,
                )
            }
        }

        // Generate access token
        const accessToken = generateAccessToken(client_id)

        return c.json({
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: getAccessTokenExpiresIn(),
        })
    })

    return oauth
}
