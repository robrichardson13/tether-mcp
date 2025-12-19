import { createHmac, timingSafeEqual } from 'crypto'

export interface JwtPayload {
    sub: string // Subject (client ID)
    type: 'access' | 'refresh' // Token type
    iat: number // Issued at (Unix timestamp)
    exp: number // Expiration (Unix timestamp)
}

export interface JwtConfig {
    secret: string
    accessTokenExpiryMs: number
    refreshTokenExpiryMs: number
}

// Default expiration times
const DEFAULT_ACCESS_TOKEN_EXPIRY_MS = 15 * 60 * 1000 // 15 minutes
const DEFAULT_REFRESH_TOKEN_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

let jwtConfig: JwtConfig | null = null

/**
 * Initialize JWT configuration from environment variables
 */
export function initJwtConfig(): JwtConfig {
    const secret = process.env.OAUTH_JWT_SECRET

    if (!secret) {
        throw new Error('OAUTH_JWT_SECRET environment variable is required for JWT token generation')
    }

    if (secret.length < 32) {
        throw new Error('OAUTH_JWT_SECRET must be at least 32 characters long')
    }

    jwtConfig = {
        secret,
        accessTokenExpiryMs: DEFAULT_ACCESS_TOKEN_EXPIRY_MS,
        refreshTokenExpiryMs: DEFAULT_REFRESH_TOKEN_EXPIRY_MS,
    }

    return jwtConfig
}

/**
 * Set JWT config directly (useful for testing)
 */
export function setJwtConfig(config: JwtConfig): void {
    jwtConfig = config
}

/**
 * Get the current JWT config
 */
export function getJwtConfig(): JwtConfig | null {
    return jwtConfig
}

/**
 * Check if JWT is configured
 */
export function isJwtConfigured(): boolean {
    return jwtConfig !== null || Boolean(process.env.OAUTH_JWT_SECRET)
}

/**
 * Base64URL encode (RFC 4648)
 */
function base64UrlEncode(data: string | Buffer): string {
    const base64 = Buffer.isBuffer(data) ? data.toString('base64') : Buffer.from(data).toString('base64')
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Base64URL decode (RFC 4648)
 */
function base64UrlDecode(str: string): string {
    // Add padding back
    const padded = str + '='.repeat((4 - (str.length % 4)) % 4)
    const base64 = padded.replace(/-/g, '+').replace(/_/g, '/')
    return Buffer.from(base64, 'base64').toString('utf-8')
}

/**
 * Create HMAC-SHA256 signature
 */
function createSignature(data: string, secret: string): string {
    const hmac = createHmac('sha256', secret)
    hmac.update(data)
    return base64UrlEncode(hmac.digest())
}

/**
 * Verify HMAC-SHA256 signature using timing-safe comparison
 */
function verifySignature(data: string, signature: string, secret: string): boolean {
    const expectedSignature = createSignature(data, secret)

    // Use timing-safe comparison to prevent timing attacks
    if (signature.length !== expectedSignature.length) {
        // Still do comparison to maintain constant time
        const dummy = Buffer.alloc(signature.length)
        timingSafeEqual(Buffer.from(signature), dummy)
        return false
    }

    return timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
}

/**
 * Create a JWT token
 */
export function createJwt(payload: JwtPayload, secret: string): string {
    const header = {
        alg: 'HS256',
        typ: 'JWT',
    }

    const encodedHeader = base64UrlEncode(JSON.stringify(header))
    const encodedPayload = base64UrlEncode(JSON.stringify(payload))
    const dataToSign = `${encodedHeader}.${encodedPayload}`
    const signature = createSignature(dataToSign, secret)

    return `${dataToSign}.${signature}`
}

/**
 * Verify and decode a JWT token
 * Returns the payload if valid, null if invalid or expired
 */
export function verifyJwt(token: string, secret: string): JwtPayload | null {
    try {
        const parts = token.split('.')
        if (parts.length !== 3) {
            return null
        }

        const [encodedHeader, encodedPayload, signature] = parts
        const dataToVerify = `${encodedHeader}.${encodedPayload}`

        // Verify signature
        if (!verifySignature(dataToVerify, signature, secret)) {
            return null
        }

        // Decode and parse payload
        const payloadJson = base64UrlDecode(encodedPayload)
        const payload = JSON.parse(payloadJson) as JwtPayload

        // Check expiration
        const now = Math.floor(Date.now() / 1000)
        if (payload.exp < now) {
            return null
        }

        return payload
    } catch {
        return null
    }
}

/**
 * Generate an access token JWT
 */
export function generateAccessTokenJwt(clientId: string): string {
    if (!jwtConfig) {
        throw new Error('JWT not configured. Call initJwtConfig() first.')
    }

    const now = Math.floor(Date.now() / 1000)
    const payload: JwtPayload = {
        sub: clientId,
        type: 'access',
        iat: now,
        exp: now + Math.floor(jwtConfig.accessTokenExpiryMs / 1000),
    }

    return createJwt(payload, jwtConfig.secret)
}

/**
 * Generate a refresh token JWT
 */
export function generateRefreshTokenJwt(clientId: string): string {
    if (!jwtConfig) {
        throw new Error('JWT not configured. Call initJwtConfig() first.')
    }

    const now = Math.floor(Date.now() / 1000)
    const payload: JwtPayload = {
        sub: clientId,
        type: 'refresh',
        iat: now,
        exp: now + Math.floor(jwtConfig.refreshTokenExpiryMs / 1000),
    }

    return createJwt(payload, jwtConfig.secret)
}

/**
 * Validate an access token JWT
 * Returns the client ID if valid, null if invalid
 */
export function validateAccessTokenJwt(token: string): string | null {
    if (!jwtConfig) {
        return null
    }

    const payload = verifyJwt(token, jwtConfig.secret)
    if (!payload) {
        return null
    }

    if (payload.type !== 'access') {
        return null
    }

    return payload.sub
}

/**
 * Validate a refresh token JWT
 * Returns the client ID if valid, null if invalid
 */
export function validateRefreshTokenJwt(token: string): string | null {
    if (!jwtConfig) {
        return null
    }

    const payload = verifyJwt(token, jwtConfig.secret)
    if (!payload) {
        return null
    }

    if (payload.type !== 'refresh') {
        return null
    }

    return payload.sub
}

/**
 * Get access token expiry in seconds
 */
export function getAccessTokenExpirySeconds(): number {
    if (!jwtConfig) {
        return Math.floor(DEFAULT_ACCESS_TOKEN_EXPIRY_MS / 1000)
    }
    return Math.floor(jwtConfig.accessTokenExpiryMs / 1000)
}

/**
 * Get refresh token expiry in seconds
 */
export function getRefreshTokenExpirySeconds(): number {
    if (!jwtConfig) {
        return Math.floor(DEFAULT_REFRESH_TOKEN_EXPIRY_MS / 1000)
    }
    return Math.floor(jwtConfig.refreshTokenExpiryMs / 1000)
}
