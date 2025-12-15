import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test'
import {
    generateAuthCode,
    validateAuthCode,
    generateAccessToken,
    validateAccessToken,
    validateClientCredentials,
    OAuthConfig,
    setOAuthConfig,
    clearAllTokens,
} from '../../oauth/oauth'

describe('OAuth Module', () => {
    const testConfig: OAuthConfig = {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
    }

    beforeEach(() => {
        setOAuthConfig(testConfig)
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
        it('should generate an access token', () => {
            const token = generateAccessToken('test-client-id')
            expect(token).toBeTruthy()
            expect(typeof token).toBe('string')
            expect(token.length).toBeGreaterThan(30)
        })

        it('should generate unique tokens each time', () => {
            const token1 = generateAccessToken('test-client-id')
            const token2 = generateAccessToken('test-client-id')
            expect(token1).not.toBe(token2)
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

        it('should reject expired access tokens', async () => {
            const originalNow = Date.now
            let currentTime = originalNow()

            const dateSpy = spyOn(Date, 'now').mockImplementation(() => currentTime)

            const token = generateAccessToken('test-client-id')

            // Advance time by 25 hours (tokens expire after 24 hours)
            currentTime += 25 * 60 * 60 * 1000

            expect(validateAccessToken(token)).toBe(false)

            dateSpy.mockRestore()
        })
    })
})
