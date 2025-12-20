import { describe, it, expect, beforeEach, spyOn } from 'bun:test'
import {
    createJwt,
    verifyJwt,
    setJwtConfig,
    initJwtConfig,
    generateAccessTokenJwt,
    generateRefreshTokenJwt,
    validateAccessTokenJwt,
    validateRefreshTokenJwt,
    getAccessTokenExpirySeconds,
    getRefreshTokenExpirySeconds,
    type JwtPayload,
    type JwtConfig,
} from '../../oauth/jwt'

describe('JWT Module', () => {
    const testSecret = 'test-secret-key-that-is-at-least-32-chars-long'

    const testJwtConfig: JwtConfig = {
        secret: testSecret,
        accessTokenExpiryMs: 15 * 60 * 1000, // 15 minutes
        refreshTokenExpiryMs: 30 * 24 * 60 * 60 * 1000, // 30 days
    }

    beforeEach(() => {
        setJwtConfig(testJwtConfig)
    })

    describe('createJwt and verifyJwt', () => {
        it('should create a valid JWT with correct format', () => {
            const now = Math.floor(Date.now() / 1000)
            const payload: JwtPayload = {
                sub: 'test-client',
                type: 'access',
                iat: now,
                exp: now + 3600,
            }

            const token = createJwt(payload, testSecret)

            // JWT should have 3 parts separated by dots
            const parts = token.split('.')
            expect(parts.length).toBe(3)

            // Header should be valid JSON
            const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString())
            expect(header.alg).toBe('HS256')
            expect(header.typ).toBe('JWT')
        })

        it('should verify a valid JWT', () => {
            const now = Math.floor(Date.now() / 1000)
            const payload: JwtPayload = {
                sub: 'test-client',
                type: 'access',
                iat: now,
                exp: now + 3600,
            }

            const token = createJwt(payload, testSecret)
            const verified = verifyJwt(token, testSecret)

            expect(verified).not.toBeNull()
            expect(verified!.sub).toBe('test-client')
            expect(verified!.type).toBe('access')
        })

        it('should reject JWT with invalid signature', () => {
            const now = Math.floor(Date.now() / 1000)
            const payload: JwtPayload = {
                sub: 'test-client',
                type: 'access',
                iat: now,
                exp: now + 3600,
            }

            const token = createJwt(payload, testSecret)
            const verified = verifyJwt(token, 'wrong-secret-that-is-at-least-32-chars')

            expect(verified).toBeNull()
        })

        it('should reject expired JWT', () => {
            const now = Math.floor(Date.now() / 1000)
            const payload: JwtPayload = {
                sub: 'test-client',
                type: 'access',
                iat: now - 7200, // 2 hours ago
                exp: now - 3600, // expired 1 hour ago
            }

            const token = createJwt(payload, testSecret)
            const verified = verifyJwt(token, testSecret)

            expect(verified).toBeNull()
        })

        it('should reject malformed JWT', () => {
            expect(verifyJwt('not-a-jwt', testSecret)).toBeNull()
            expect(verifyJwt('only.two.parts', testSecret)).toBeNull()
            expect(verifyJwt('', testSecret)).toBeNull()
        })

        it('should reject JWT with tampered payload', () => {
            const now = Math.floor(Date.now() / 1000)
            const payload: JwtPayload = {
                sub: 'test-client',
                type: 'access',
                iat: now,
                exp: now + 3600,
            }

            const token = createJwt(payload, testSecret)
            const parts = token.split('.')

            // Tamper with the payload
            const tamperedPayload = { ...payload, sub: 'hacker-client' }
            const tamperedPayloadEncoded = Buffer.from(JSON.stringify(tamperedPayload)).toString('base64url')
            const tamperedToken = `${parts[0]}.${tamperedPayloadEncoded}.${parts[2]}`

            const verified = verifyJwt(tamperedToken, testSecret)
            expect(verified).toBeNull()
        })
    })

    describe('generateAccessTokenJwt', () => {
        it('should generate a valid access token JWT', () => {
            const token = generateAccessTokenJwt('test-client')
            const verified = verifyJwt(token, testSecret)

            expect(verified).not.toBeNull()
            expect(verified!.sub).toBe('test-client')
            expect(verified!.type).toBe('access')
        })
    })

    describe('generateRefreshTokenJwt', () => {
        it('should generate a valid refresh token JWT', () => {
            const token = generateRefreshTokenJwt('test-client')
            const verified = verifyJwt(token, testSecret)

            expect(verified).not.toBeNull()
            expect(verified!.sub).toBe('test-client')
            expect(verified!.type).toBe('refresh')
        })
    })

    describe('validateAccessTokenJwt', () => {
        it('should validate a valid access token', () => {
            const token = generateAccessTokenJwt('test-client')
            const clientId = validateAccessTokenJwt(token)

            expect(clientId).toBe('test-client')
        })

        it('should reject a refresh token', () => {
            const token = generateRefreshTokenJwt('test-client')
            const clientId = validateAccessTokenJwt(token)

            expect(clientId).toBeNull()
        })

        it('should reject an expired access token', () => {
            const originalNow = Date.now
            let currentTime = originalNow()

            const dateSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

            const token = generateAccessTokenJwt('test-client')

            // Advance time past expiry
            currentTime += 16 * 60 * 1000 // 16 minutes

            const clientId = validateAccessTokenJwt(token)
            expect(clientId).toBeNull()

            dateSpy.mockRestore()
        })
    })

    describe('validateRefreshTokenJwt', () => {
        it('should validate a valid refresh token', () => {
            const token = generateRefreshTokenJwt('test-client')
            const clientId = validateRefreshTokenJwt(token)

            expect(clientId).toBe('test-client')
        })

        it('should reject an access token', () => {
            const token = generateAccessTokenJwt('test-client')
            const clientId = validateRefreshTokenJwt(token)

            expect(clientId).toBeNull()
        })
    })

    describe('expiry helpers', () => {
        it('should return correct access token expiry in seconds', () => {
            expect(getAccessTokenExpirySeconds()).toBe(900) // 15 minutes
        })

        it('should return correct refresh token expiry in seconds', () => {
            expect(getRefreshTokenExpirySeconds()).toBe(2592000) // 30 days
        })
    })

    describe('initJwtConfig from environment', () => {
        it('should throw error if OAUTH_JWT_SECRET is not set', () => {
            const originalSecret = process.env.OAUTH_JWT_SECRET
            delete process.env.OAUTH_JWT_SECRET

            expect(() => initJwtConfig()).toThrow('OAUTH_JWT_SECRET environment variable is required')

            // Restore
            if (originalSecret) {
                process.env.OAUTH_JWT_SECRET = originalSecret
            }
        })

        it('should throw error if OAUTH_JWT_SECRET is too short', () => {
            const originalSecret = process.env.OAUTH_JWT_SECRET
            process.env.OAUTH_JWT_SECRET = 'short' // Less than 32 chars

            expect(() => initJwtConfig()).toThrow('OAUTH_JWT_SECRET must be at least 32 characters long')

            // Restore
            if (originalSecret) {
                process.env.OAUTH_JWT_SECRET = originalSecret
            } else {
                delete process.env.OAUTH_JWT_SECRET
            }
        })

        it('should succeed with valid OAUTH_JWT_SECRET', () => {
            const originalSecret = process.env.OAUTH_JWT_SECRET
            process.env.OAUTH_JWT_SECRET = 'valid-secret-that-is-at-least-32-characters-long'

            expect(() => initJwtConfig()).not.toThrow()

            // Restore
            if (originalSecret) {
                process.env.OAUTH_JWT_SECRET = originalSecret
            } else {
                delete process.env.OAUTH_JWT_SECRET
            }
        })
    })
})
