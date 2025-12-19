import { randomBytes, timingSafeEqual, createHash } from 'crypto'
import {
    initJwtConfig,
    setJwtConfig,
    generateAccessTokenJwt,
    generateRefreshTokenJwt,
    validateAccessTokenJwt,
    validateRefreshTokenJwt,
    getAccessTokenExpirySeconds,
    getRefreshTokenExpirySeconds,
    type JwtConfig,
} from './jwt'

// Re-export JwtConfig type for use in tests
export type { JwtConfig } from './jwt'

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

// In-memory storage for auth codes (short-lived, one-time use)
// Access/refresh tokens are now JWTs and don't need storage
const authCodes = new Map<string, AuthCodeData>()
const registeredClients = new Map<string, RegisteredClient>()

// Configuration
let config: OAuthConfig | null = null

// Expiration times
const AUTH_CODE_EXPIRY_MS = 10 * 60 * 1000 // 10 minutes
// Access/refresh token expiry is configured in JWT config

/**
 * Set OAuth configuration
 */
export function setOAuthConfig(newConfig: OAuthConfig): void {
    config = newConfig
}

/**
 * Set JWT configuration (for testing)
 */
export function setOAuthJwtConfig(jwtCfg: JwtConfig): void {
    setJwtConfig(jwtCfg)
}

/**
 * Initialize OAuth from environment variables
 * This sets up both OAuth config and JWT config
 */
export function initOAuth(): void {
    // Initialize OAuth config
    const oauthConfig = getOAuthConfigFromEnv()
    setOAuthConfig(oauthConfig)

    // Initialize JWT config
    initJwtConfig()

    console.log('[oauth] initialized with JWT support')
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
 * Clear all in-memory data (useful for testing)
 * Note: JWT tokens cannot be invalidated without rotating the secret
 */
export function clearAllTokens(): void {
    authCodes.clear()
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
 * Token response structure
 */
export interface TokenResponse {
    accessToken: string
    refreshToken: string
    expiresIn: number
    refreshExpiresIn: number
}

/**
 * Generate access and refresh tokens
 */
export function generateTokens(clientId: string): TokenResponse {
    const accessToken = generateAccessTokenJwt(clientId)
    const refreshToken = generateRefreshTokenJwt(clientId)

    return {
        accessToken,
        refreshToken,
        expiresIn: getAccessTokenExpirySeconds(),
        refreshExpiresIn: getRefreshTokenExpirySeconds(),
    }
}

/**
 * Generate an access token (legacy function for compatibility)
 * @deprecated Use generateTokens() instead to get both access and refresh tokens
 */
export function generateAccessToken(clientId: string): string {
    return generateAccessTokenJwt(clientId)
}

/**
 * Validate an access token
 * Checks static bearer token first (MCP_AUTH_TOKEN), then JWT tokens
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

    // Validate JWT access token
    const clientId = validateAccessTokenJwt(actualToken)
    return clientId !== null
}

/**
 * Validate a refresh token and return the client ID
 * Returns null if invalid
 */
export function validateRefreshToken(token: string): string | null {
    if (!token) return null
    return validateRefreshTokenJwt(token)
}

/**
 * Get the expiration time in seconds for access tokens
 */
export function getAccessTokenExpiresIn(): number {
    return getAccessTokenExpirySeconds()
}

/**
 * Get the expiration time in seconds for refresh tokens
 */
export function getRefreshTokenExpiresIn(): number {
    return getRefreshTokenExpirySeconds()
}
