import { Hono } from 'hono'
import {
    generateAuthCode,
    validateAuthCode,
    validateClientCredentials,
    validateClientId,
    generateTokens,
    validateRefreshToken,
    // registerClient, // TODO: Enable when DCR is needed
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
     * - code_challenge: PKCE code challenge (optional but recommended)
     * - code_challenge_method: Must be "S256" if code_challenge is present
     */
    oauth.get('/authorize', c => {
        const clientId = c.req.query('client_id')
        const redirectUri = c.req.query('redirect_uri')
        const responseType = c.req.query('response_type')
        const state = c.req.query('state')
        const codeChallenge = c.req.query('code_challenge')
        const codeChallengeMethod = c.req.query('code_challenge_method')

        console.log('[oauth] /authorize request:', {
            clientId,
            redirectUri,
            responseType,
            hasCodeChallenge: !!codeChallenge,
            codeChallengeMethod,
        })

        // Validate required parameters
        if (!clientId || !redirectUri) {
            console.log('[oauth] /authorize: missing required params')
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
            console.log('[oauth] /authorize: unsupported response_type:', responseType)
            return c.json(
                {
                    error: 'unsupported_response_type',
                    error_description: 'Only response_type=code is supported',
                },
                400,
            )
        }

        // Validate PKCE code_challenge_method if code_challenge is present
        if (codeChallenge && codeChallengeMethod !== 'S256') {
            console.log('[oauth] /authorize: invalid code_challenge_method:', codeChallengeMethod)
            return c.json(
                {
                    error: 'invalid_request',
                    error_description: 'Only code_challenge_method=S256 is supported',
                },
                400,
            )
        }

        // Generate authorization code (validates client_id internally)
        const code = generateAuthCode(clientId, redirectUri, codeChallenge, codeChallengeMethod)

        if (!code) {
            console.log('[oauth] /authorize: failed to generate code')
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

        console.log('[oauth] /authorize: redirecting to:', redirectUrl.toString())
        return c.redirect(redirectUrl.toString(), 302)
    })

    /**
     * Token endpoint
     * POST /oauth/token
     *
     * Supports grant types:
     * - authorization_code: Exchange auth code for access token
     * - client_credentials: Direct token request with client credentials
     * - refresh_token: Exchange refresh token for new access token
     *
     * Body params (form-urlencoded or JSON):
     * - grant_type: "authorization_code", "client_credentials", or "refresh_token"
     * - client_id: The client identifier
     * - client_secret: The client secret
     * - code: The authorization code (for authorization_code grant)
     * - redirect_uri: Must match the original redirect_uri (for authorization_code grant)
     * - code_verifier: PKCE code verifier (for authorization_code grant with PKCE)
     * - refresh_token: The refresh token (for refresh_token grant)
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

        const { grant_type, client_id, client_secret, code, redirect_uri, code_verifier, refresh_token } = params

        console.log('[oauth] /token request:', {
            grant_type,
            client_id,
            hasClientSecret: !!client_secret,
            hasCode: !!code,
            redirect_uri,
            hasCodeVerifier: !!code_verifier,
            hasRefreshToken: !!refresh_token,
        })

        // Validate grant type
        if (
            grant_type !== 'authorization_code' &&
            grant_type !== 'client_credentials' &&
            grant_type !== 'refresh_token'
        ) {
            console.log('[oauth] /token: unsupported grant_type:', grant_type)
            return c.json(
                {
                    error: 'unsupported_grant_type',
                    error_description: 'Supported grant types: authorization_code, client_credentials, refresh_token',
                },
                400,
            )
        }

        // Handle refresh_token grant
        if (grant_type === 'refresh_token') {
            if (!refresh_token) {
                console.log('[oauth] /token: missing refresh_token')
                return c.json(
                    {
                        error: 'invalid_request',
                        error_description: 'Missing required parameter: refresh_token',
                    },
                    400,
                )
            }

            // Validate refresh token and get client ID
            const tokenClientId = validateRefreshToken(refresh_token)
            if (!tokenClientId) {
                console.log('[oauth] /token: invalid refresh token')
                return c.json(
                    {
                        error: 'invalid_grant',
                        error_description: 'Invalid or expired refresh token',
                    },
                    400,
                )
            }

            // Verify client_id matches (if provided) for security
            if (client_id && !validateClientId(client_id)) {
                console.log('[oauth] /token: invalid client_id for refresh')
                return c.json(
                    {
                        error: 'invalid_client',
                        error_description: 'Invalid client_id',
                    },
                    401,
                )
            }

            // Generate new tokens
            const tokens = generateTokens(tokenClientId)

            console.log('[oauth] /token: refreshed tokens for client:', tokenClientId)
            return c.json({
                access_token: tokens.accessToken,
                refresh_token: tokens.refreshToken,
                token_type: 'Bearer',
                expires_in: tokens.expiresIn,
            })
        }

        // For authorization_code and client_credentials, validate client credentials
        if (!validateClientCredentials(client_id, client_secret)) {
            console.log('[oauth] /token: invalid client credentials')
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
                console.log('[oauth] /token: missing code or redirect_uri')
                return c.json(
                    {
                        error: 'invalid_request',
                        error_description: 'Missing required parameters: code and redirect_uri',
                    },
                    400,
                )
            }

            if (!validateAuthCode(code, client_id, redirect_uri, code_verifier)) {
                console.log('[oauth] /token: auth code validation failed')
                return c.json(
                    {
                        error: 'invalid_grant',
                        error_description: 'Invalid or expired authorization code',
                    },
                    400,
                )
            }
        }

        // Generate tokens (both access and refresh)
        const tokens = generateTokens(client_id)

        console.log('[oauth] /token: issued tokens')
        return c.json({
            access_token: tokens.accessToken,
            refresh_token: tokens.refreshToken,
            token_type: 'Bearer',
            expires_in: tokens.expiresIn,
        })
    })

    // TODO: Enable Dynamic Client Registration when needed
    // /**
    //  * Dynamic Client Registration endpoint (RFC 7591)
    //  * POST /oauth/register
    //  *
    //  * Allows MCP clients to register themselves and obtain credentials
    //  */
    // oauth.post('/register', async c => {
    //     let body: Record<string, unknown>
    //
    //     try {
    //         body = await c.req.json()
    //     } catch {
    //         return c.json(
    //             {
    //                 error: 'invalid_request',
    //                 error_description: 'Request body must be valid JSON',
    //             },
    //             400,
    //         )
    //     }
    //
    //     const clientName = body.client_name as string | undefined
    //     const redirectUris = body.redirect_uris as string[] | undefined
    //
    //     console.log('[oauth] /register request:', {
    //         clientName,
    //         redirectUris,
    //     })
    //
    //     // redirect_uris is required per RFC 7591
    //     if (!redirectUris || !Array.isArray(redirectUris) || redirectUris.length === 0) {
    //         return c.json(
    //             {
    //                 error: 'invalid_request',
    //                 error_description: 'redirect_uris is required and must be a non-empty array',
    //             },
    //             400,
    //         )
    //     }
    //
    //     // Register the client
    //     const client = registerClient(clientName, redirectUris)
    //
    //     console.log('[oauth] /register: registered client:', client.clientId)
    //
    //     // Return client credentials per RFC 7591
    //     return c.json(
    //         {
    //             client_id: client.clientId,
    //             client_secret: client.clientSecret,
    //             client_name: client.clientName,
    //             redirect_uris: client.redirectUris,
    //             client_id_issued_at: Math.floor(client.createdAt / 1000),
    //         },
    //         201,
    //     )
    // })

    return oauth
}
