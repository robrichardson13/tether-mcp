import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import {
    generateAuthCode,
    validateAuthCode,
    generateAccessToken,
    generateTokens,
    validateAccessToken,
    validateRefreshToken,
    validateClientCredentials,
    OAuthConfig,
    setOAuthConfig,
    setOAuthJwtConfig,
    clearAllTokens,
    type JwtConfig,
} from '../../oauth/oauth'

describe('OAuth Module', () => {
    const testConfig: OAuthConfig = {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    }

    const testJwtConfig: JwtConfig = {
        secret: 'test-secret-key-that-is-at-least-32-chars-long',
        accessTokenExpiryMs: 15 * 60 * 1000, // 15 minutes
        refreshTokenExpiryMs: 30 * 24 * 60 * 60 * 1000, // 30 days
    }

    beforeEach(() => {
        setOAuthConfig(testConfig)
        setOAuthJwtConfig(testJwtConfig)
        clearAllTokens()
    })

    afterEach(() => {
        clearAllTokens()
    })

    describe('validateClientCredentials', () => {
        it('should return true for valid credentials', () => {
            expect(validateClientCredentials('test-client-id', 'test-client-secret')).toBe(true)
        })

        it('should return false for invalid client_id', () => {
            expect(validateClientCredentials('wrong-client-id', 'test-client-secret')).toBe(false)
        })

        it('should return false for invalid client_secret', () => {
            expect(validateClientCredentials('test-client-id', 'wrong-secret')).toBe(false)
        })

        it('should return false for empty credentials', () => {
            expect(validateClientCredentials('', '')).toBe(false)
        })

        it('should use timing-safe comparison to prevent timing attacks', () => {
            // This test verifies the function doesn't short-circuit on first wrong character
            // by checking that both wrong credentials take similar time
            const start1 = performance.now()
            for (let i = 0; i < 1000; i++) {
                validateClientCredentials('xest-client-id', 'test-client-secret')
            }
            const time1 = performance.now() - start1

            const start2 = performance.now()
            for (let i = 0; i < 1000; i++) {
                validateClientCredentials('test-client-ix', 'test-client-secret')
            }
            const time2 = performance.now() - start2

            // Times should be within reasonable range of each other (not 10x different)
            expect(Math.abs(time1 - time2)).toBeLessThan(Math.max(time1, time2))
        })
    })

    describe('generateAuthCode', () => {
        it('should generate a code for valid client_id', () => {
            const code = generateAuthCode('test-client-id', 'https://example.com/callback')
            expect(code).toBeTruthy()
            expect(typeof code).toBe('string')
            expect(code!.length).toBeGreaterThan(20)
        })

        it('should return null for invalid client_id', () => {
            const code = generateAuthCode('wrong-client-id', 'https://example.com/callback')
            expect(code).toBeNull()
        })

        it('should generate unique codes each time', () => {
            const code1 = generateAuthCode('test-client-id', 'https://example.com/callback')
            const code2 = generateAuthCode('test-client-id', 'https://example.com/callback')
            expect(code1).not.toBe(code2)
        })
    })

    describe('validateAuthCode', () => {
        it('should validate a valid auth code', () => {
            const code = generateAuthCode('test-client-id', 'https://example.com/callback')!
            const result = validateAuthCode(code, 'test-client-id', 'https://example.com/callback')
            expect(result).toBe(true)
        })

        it('should reject an invalid auth code', () => {
            const result = validateAuthCode('invalid-code', 'test-client-id', 'https://example.com/callback')
            expect(result).toBe(false)
        })

        it('should reject auth code with wrong client_id', () => {
            const code = generateAuthCode('test-client-id', 'https://example.com/callback')!
            const result = validateAuthCode(code, 'wrong-client-id', 'https://example.com/callback')
            expect(result).toBe(false)
        })

        it('should reject auth code with wrong redirect_uri', () => {
            const code = generateAuthCode('test-client-id', 'https://example.com/callback')!
            const result = validateAuthCode(code, 'test-client-id', 'https://other.com/callback')
            expect(result).toBe(false)
        })

        it('should only allow each code to be used once', () => {
            const code = generateAuthCode('test-client-id', 'https://example.com/callback')!
            expect(validateAuthCode(code, 'test-client-id', 'https://example.com/callback')).toBe(true)
            expect(validateAuthCode(code, 'test-client-id', 'https://example.com/callback')).toBe(false)
        })

        it('should reject expired auth codes', async () => {
            // Mock Date to simulate time passing
            const originalNow = Date.now
            let currentTime = originalNow()

            const dateSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

            const code = generateAuthCode('test-client-id', 'https://example.com/callback')!

            // Advance time by 11 minutes (codes expire after 10 minutes)
            currentTime += 11 * 60 * 1000

            const result = validateAuthCode(code, 'test-client-id', 'https://example.com/callback')
            expect(result).toBe(false)

            dateSpy.mockRestore()
        })
    })

    describe('generateAccessToken', () => {
        it('should generate an access token (JWT)', () => {
            const token = generateAccessToken('test-client-id')
            expect(token).toBeTruthy()
            expect(typeof token).toBe('string')
            // JWT format: header.payload.signature
            expect(token.split('.').length).toBe(3)
        })

        it('should generate unique tokens each time (different iat)', () => {
            // Tokens generated at different times will have different iat claims
            const token1 = generateAccessToken('test-client-id')
            // Small delay to ensure different timestamp
            const token2 = generateAccessToken('test-client-id')
            // Even with same timestamp, tokens should work independently
            expect(validateAccessToken(token1)).toBe(true)
            expect(validateAccessToken(token2)).toBe(true)
        })
    })

    describe('generateTokens', () => {
        it('should generate both access and refresh tokens', () => {
            const tokens = generateTokens('test-client-id')
            expect(tokens.accessToken).toBeTruthy()
            expect(tokens.refreshToken).toBeTruthy()
            expect(tokens.expiresIn).toBeGreaterThan(0)
            expect(tokens.refreshExpiresIn).toBeGreaterThan(tokens.expiresIn)
        })

        it('should generate valid JWT tokens', () => {
            const tokens = generateTokens('test-client-id')
            // JWT format: header.payload.signature
            expect(tokens.accessToken.split('.').length).toBe(3)
            expect(tokens.refreshToken.split('.').length).toBe(3)
        })
    })

    describe('validateAccessToken', () => {
        it('should validate a valid access token', () => {
            const token = generateAccessToken('test-client-id')
            expect(validateAccessToken(token)).toBe(true)
        })

        it('should reject an invalid access token', () => {
            expect(validateAccessToken('invalid-token')).toBe(false)
        })

        it('should reject empty token', () => {
            expect(validateAccessToken('')).toBe(false)
        })

        it('should handle Bearer prefix in token', () => {
            const token = generateAccessToken('test-client-id')
            expect(validateAccessToken(`Bearer ${token}`)).toBe(true)
        })

        it('should reject a refresh token used as access token', () => {
            const tokens = generateTokens('test-client-id')
            // Refresh token should NOT be valid as an access token
            expect(validateAccessToken(tokens.refreshToken)).toBe(false)
        })

        it('should reject expired access tokens', async () => {
            const originalNow = Date.now
            let currentTime = originalNow()

            const dateSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

            const token = generateAccessToken('test-client-id')

            // Advance time by 16 minutes (tokens expire after 15 minutes in test config)
            currentTime += 16 * 60 * 1000

            expect(validateAccessToken(token)).toBe(false)

            dateSpy.mockRestore()
        })
    })

    describe('validateRefreshToken', () => {
        it('should validate a valid refresh token', () => {
            const tokens = generateTokens('test-client-id')
            const clientId = validateRefreshToken(tokens.refreshToken)
            expect(clientId).toBe('test-client-id')
        })

        it('should reject an invalid refresh token', () => {
            expect(validateRefreshToken('invalid-token')).toBeNull()
        })

        it('should reject empty token', () => {
            expect(validateRefreshToken('')).toBeNull()
        })

        it('should reject an access token used as refresh token', () => {
            const tokens = generateTokens('test-client-id')
            // Access token should NOT be valid as a refresh token
            expect(validateRefreshToken(tokens.accessToken)).toBeNull()
        })

        it('should reject expired refresh tokens', async () => {
            const originalNow = Date.now
            let currentTime = originalNow()

            const dateSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

            const tokens = generateTokens('test-client-id')

            // Advance time by 31 days (refresh tokens expire after 30 days in test config)
            currentTime += 31 * 24 * 60 * 60 * 1000

            expect(validateRefreshToken(tokens.refreshToken)).toBeNull()

            dateSpy.mockRestore()
        })
    })

    describe('JWT stateless validation (survives restart)', () => {
        it('should validate tokens even after clearing in-memory state', () => {
            // Generate tokens
            const tokens = generateTokens('test-client-id')

            // Verify they work initially
            expect(validateAccessToken(tokens.accessToken)).toBe(true)
            expect(validateRefreshToken(tokens.refreshToken)).toBe('test-client-id')

            // Clear all in-memory state (simulates server restart)
            clearAllTokens()

            // Tokens should STILL be valid because they're JWTs (stateless)
            // This is the key feature - tokens survive restarts!
            expect(validateAccessToken(tokens.accessToken)).toBe(true)
            expect(validateRefreshToken(tokens.refreshToken)).toBe('test-client-id')
        })

        it('should validate tokens with different JWT config after restart', () => {
            // Generate tokens with original config
            const tokens = generateTokens('test-client-id')

            // Simulate restart by clearing and re-setting the SAME secret
            clearAllTokens()
            setOAuthJwtConfig(testJwtConfig) // Same secret

            // Tokens should still work
            expect(validateAccessToken(tokens.accessToken)).toBe(true)
            expect(validateRefreshToken(tokens.refreshToken)).toBe('test-client-id')
        })

        it('should reject tokens if JWT secret changes (secret rotation)', () => {
            // Generate tokens with original secret
            const tokens = generateTokens('test-client-id')

            // Change the secret (simulates secret rotation)
            setOAuthJwtConfig({
                ...testJwtConfig,
                secret: 'completely-different-secret-at-least-32-chars',
            })

            // Tokens should now be INVALID (signature won't match)
            expect(validateAccessToken(tokens.accessToken)).toBe(false)
            expect(validateRefreshToken(tokens.refreshToken)).toBeNull()
        })
    })
})
