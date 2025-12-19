export {
    setOAuthConfig,
    setOAuthJwtConfig,
    initOAuth,
    getOAuthConfigFromEnv,
    isOAuthEnabled,
    isBearerTokenEnabled,
    getBearerToken,
    clearAllTokens,
    validateClientCredentials,
    validateClientId,
    generateAuthCode,
    validateAuthCode,
    generateAccessToken,
    generateTokens,
    validateAccessToken,
    validateRefreshToken,
    getAccessTokenExpiresIn,
    getRefreshTokenExpiresIn,
    registerClient,
    getRegisteredClient,
    type OAuthConfig,
    type RegisteredClient,
    type TokenResponse,
} from './oauth'

export { createOAuthRoutes } from './routes'
export { oauthMiddleware } from './middleware'
export { registerOAuthWellKnownEndpoints } from './well-known'

// Re-export JWT types for testing
export { type JwtConfig, type JwtPayload } from './jwt'
