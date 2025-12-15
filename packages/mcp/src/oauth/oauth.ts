import { randomBytes, timingSafeEqual } from 'crypto'

export interface OAuthConfig {
    clientId: string
    clientSecret: string
}

interface AuthCodeData {
    clientId: string
    redirectUri: string
    createdAt: number
}

interface AccessTokenData {
    clientId: string
    createdAt: number
}

// In-memory storage (sufficient for single-instance MVP)
const authCodes = new Map<string, AuthCodeData>()
const accessTokens = new Map<string, AccessTokenData>()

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
 * Clear all tokens (useful for testing)
 */
export function clearAllTokens(): void {
    authCodes.clear()
    accessTokens.clear()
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
 * Validate client credentials against configuration
 */
export function validateClientCredentials(clientId: string, clientSecret: string): boolean {
    if (!config) return false
    if (!clientId || !clientSecret) return false

    const validId = timingSafeCompare(clientId, config.clientId)
    const validSecret = timingSafeCompare(clientSecret, config.clientSecret)

    return validId && validSecret
}

/**
 * Validate just the client_id (for authorize endpoint)
 */
export function validateClientId(clientId: string): boolean {
    if (!config) return false
    if (!clientId) return false

    return timingSafeCompare(clientId, config.clientId)
}

/**
 * Generate an authorization code for the given client
 */
export function generateAuthCode(clientId: string, redirectUri: string): string | null {
    if (!validateClientId(clientId)) {
        return null
    }

    const code = randomBytes(32).toString('hex')

    authCodes.set(code, {
        clientId,
        redirectUri,
        createdAt: Date.now(),
    })

    return code
}

/**
 * Validate and consume an authorization code
 */
export function validateAuthCode(code: string, clientId: string, redirectUri: string): boolean {
    const data = authCodes.get(code)

    if (!data) {
        return false
    }

    // Check expiration
    if (Date.now() - data.createdAt > AUTH_CODE_EXPIRY_MS) {
        authCodes.delete(code)
        return false
    }

    // Validate client_id and redirect_uri match
    if (!timingSafeCompare(data.clientId, clientId)) {
        return false
    }

    if (!timingSafeCompare(data.redirectUri, redirectUri)) {
        return false
    }

    // Consume the code (one-time use)
    authCodes.delete(code)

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
 */
export function validateAccessToken(token: string): boolean {
    if (!token) return false

    // Handle Bearer prefix
    const actualToken = token.startsWith('Bearer ') ? token.slice(7) : token

    if (!actualToken) return false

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
