export {
    setOAuthConfig,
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
    validateAccessToken,
    getAccessTokenExpiresIn,
    registerClient,
    getRegisteredClient,
    type OAuthConfig,
    type RegisteredClient,
} from './oauth'

export { createOAuthRoutes } from './routes'
export { oauthMiddleware } from './middleware'
export { registerOAuthWellKnownEndpoints } from './well-known'
