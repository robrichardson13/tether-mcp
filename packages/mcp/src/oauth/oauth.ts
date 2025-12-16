import { randomBytes, timingSafeEqual, createHash } from 'crypto'

export interface OAuthConfig {
    clientId: string
    clientSecret: string
}

export interface RegisteredClient {
    clientId: string
    clientSecret?: string // Optional for public clients
    clientName?: string
    redirectUris: string[]
    createdAt: number
    isPublic: boolean // True if no client_secret (public client)
}

interface AuthCodeData {
    clientId: string
    redirectUri: string
    createdAt: number
    codeChallenge?: string
    codeChallengeMethod?: string
}

interface AccessTokenData {
    clientId: string
    createdAt: number
}

// In-memory storage (sufficient for single-instance MVP)
const authCodes = new Map<string, AuthCodeData>()
const accessTokens = new Map<string, AccessTokenData>()
const registeredClients = new Map<string, RegisteredClient>()

// Configuration
let config: OAuthConfig | null = null

// Expiration times
const AUTH_CODE_EXPIRY_MS = 10 * 60 * 1000 // 10 minutes
const ACCESS_TOKEN_EXPIRY_MS = 24 * 60 * 60 * 1000 // 24 hours

/**
 * Set OAuth configuration
 */
export function setOAuthConfig(newConfig: OAuthConfig): void {
    config = newConfig
}

/**
 * Get OAuth configuration from environment variables
 */
export function getOAuthConfigFromEnv(): OAuthConfig {
    const clientId = process.env.OAUTH_CLIENT_ID
    const clientSecret = process.env.OAUTH_CLIENT_SECRET

    if (!clientId) {
        throw new Error('OAUTH_CLIENT_ID environment variable is required')
    }
    if (!clientSecret) {
        throw new Error('OAUTH_CLIENT_SECRET environment variable is required')
    }

    return { clientId, clientSecret }
}

/**
 * Check if OAuth is enabled (env vars are set)
 */
export function isOAuthEnabled(): boolean {
    return Boolean(process.env.OAUTH_CLIENT_ID && process.env.OAUTH_CLIENT_SECRET)
}

/**
 * Check if static bearer token auth is enabled
 */
export function isBearerTokenEnabled(): boolean {
    return Boolean(process.env.MCP_AUTH_TOKEN)
}

/**
 * Get the static bearer token from environment
 */
export function getBearerToken(): string | null {
    return process.env.MCP_AUTH_TOKEN || null
}

/**
 * Clear all tokens (useful for testing)
 */
export function clearAllTokens(): void {
    authCodes.clear()
    accessTokens.clear()
    registeredClients.clear()
}

/**
 * Register a dynamic client (RFC 7591)
 */
export function registerClient(clientName: string | undefined, redirectUris: string[]): RegisteredClient {
    const clientId = randomBytes(16).toString('hex')
    const clientSecret = randomBytes(32).toString('hex')

    const client: RegisteredClient = {
        clientId,
        clientSecret,
        clientName,
        redirectUris,
        createdAt: Date.now(),
        isPublic: false,
    }

    registeredClients.set(clientId, client)
    console.log('[oauth] registerClient: registered new client:', clientId)
    return client
}

/**
 * Get a registered client by ID
 */
export function getRegisteredClient(clientId: string): RegisteredClient | undefined {
    return registeredClients.get(clientId)
}

/**
 * Timing-safe string comparison to prevent timing attacks
 */
function timingSafeCompare(a: string, b: string): boolean {
    if (a.length !== b.length) {
        // Still do a comparison to maintain constant time
        const dummy = Buffer.alloc(a.length)
        timingSafeEqual(Buffer.from(a), dummy)
        return false
    }
    return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

/**
 * Validate client credentials against configuration or registered clients
 * Supports:
 * - Static config (OAUTH_CLIENT_ID/SECRET from env)
 * - Dynamically registered clients (when DCR is enabled)
 */
export function validateClientCredentials(clientId: string, clientSecret: string | undefined): boolean {
    if (!clientId || !clientSecret) return false

    // Check static config first
    if (config) {
        const validId = timingSafeCompare(clientId, config.clientId)
        if (validId) {
            return timingSafeCompare(clientSecret, config.clientSecret)
        }
    }

    // Check dynamically registered clients (for future DCR support)
    const registered = registeredClients.get(clientId)
    if (registered && registered.clientSecret) {
        return timingSafeCompare(clientSecret, registered.clientSecret)
    }

    return false
}

/**
 * Validate just the client_id (for authorize endpoint)
 * Accepts static config or dynamically registered clients
 */
export function validateClientId(clientId: string): boolean {
    if (!clientId) return false

    // Check static config
    if (config && timingSafeCompare(clientId, config.clientId)) {
        return true
    }

    // Check dynamically registered clients
    if (registeredClients.has(clientId)) {
        return true
    }

    return false
}

/**
 * Generate an authorization code for the given client
 */
export function generateAuthCode(
    clientId: string,
    redirectUri: string,
    codeChallenge?: string,
    codeChallengeMethod?: string,
): string | null {
    if (!validateClientId(clientId)) {
        console.log('[oauth] generateAuthCode: invalid client_id')
        return null
    }

    const code = randomBytes(32).toString('hex')

    authCodes.set(code, {
        clientId,
        redirectUri,
        createdAt: Date.now(),
        codeChallenge,
        codeChallengeMethod,
    })

    console.log('[oauth] generateAuthCode: created code with PKCE:', !!codeChallenge)
    return code
}

/**
 * Validate PKCE code_verifier against stored code_challenge
 */
function validatePkce(codeVerifier: string, codeChallenge: string, codeChallengeMethod: string): boolean {
    if (codeChallengeMethod !== 'S256') {
        console.log('[oauth] validatePkce: unsupported method:', codeChallengeMethod)
        return false
    }

    // S256: BASE64URL(SHA256(code_verifier)) == code_challenge
    const hash = createHash('sha256').update(codeVerifier).digest('base64url')
    const isValid = hash === codeChallenge

    console.log('[oauth] validatePkce:', isValid ? 'valid' : 'invalid')
    return isValid
}

/**
 * Validate and consume an authorization code
 */
export function validateAuthCode(code: string, clientId: string, redirectUri: string, codeVerifier?: string): boolean {
    const data = authCodes.get(code)

    if (!data) {
        console.log('[oauth] validateAuthCode: code not found')
        return false
    }

    // Check expiration
    if (Date.now() - data.createdAt > AUTH_CODE_EXPIRY_MS) {
        authCodes.delete(code)
        console.log('[oauth] validateAuthCode: code expired')
        return false
    }

    // Validate client_id and redirect_uri match
    if (!timingSafeCompare(data.clientId, clientId)) {
        console.log('[oauth] validateAuthCode: client_id mismatch')
        return false
    }

    if (!timingSafeCompare(data.redirectUri, redirectUri)) {
        console.log('[oauth] validateAuthCode: redirect_uri mismatch')
        return false
    }

    // Validate PKCE if code_challenge was stored
    if (data.codeChallenge) {
        if (!codeVerifier) {
            console.log('[oauth] validateAuthCode: PKCE required but no code_verifier provided')
            return false
        }
        if (!validatePkce(codeVerifier, data.codeChallenge, data.codeChallengeMethod || 'S256')) {
            return false
        }
    }

    // Consume the code (one-time use)
    authCodes.delete(code)

    console.log('[oauth] validateAuthCode: success')
    return true
}

/**
 * Generate an access token
 */
export function generateAccessToken(clientId: string): string {
    const token = randomBytes(48).toString('hex')

    accessTokens.set(token, {
        clientId,
        createdAt: Date.now(),
    })

    return token
}

/**
 * Validate an access token
 * Checks static bearer token first (MCP_AUTH_TOKEN), then OAuth-issued tokens
 */
export function validateAccessToken(token: string): boolean {
    if (!token) return false

    // Handle Bearer prefix
    const actualToken = token.startsWith('Bearer ') ? token.slice(7) : token

    if (!actualToken) return false

    // Check static bearer token first (for Claude Code)
    const staticToken = getBearerToken()
    if (staticToken && timingSafeCompare(actualToken, staticToken)) {
        return true
    }

    // Fall back to OAuth-issued tokens
    const data = accessTokens.get(actualToken)

    if (!data) {
        return false
    }

    // Check expiration
    if (Date.now() - data.createdAt > ACCESS_TOKEN_EXPIRY_MS) {
        accessTokens.delete(actualToken)
        return false
    }

    return true
}

/**
 * Get the expiration time in seconds for access tokens
 */
export function getAccessTokenExpiresIn(): number {
    return ACCESS_TOKEN_EXPIRY_MS / 1000
}
