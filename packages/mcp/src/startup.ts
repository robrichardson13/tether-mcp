/**
 * Startup utilities
 */

export function printStartupBanner(oauthEnabled: boolean, bearerTokenEnabled: boolean): void {
    const oauthEndpoints = oauthEnabled
        ? `║   - GET  /oauth/authorize    OAuth authorization             ║
║   - POST /oauth/token        Token exchange                   ║
║   - GET  /.well-known/oauth-authorization-server              ║
║   - GET  /.well-known/oauth-protected-resource                ║`
        : ''

    const authModes: string[] = []
    if (oauthEnabled) authModes.push('OAuth')
    if (bearerTokenEnabled) authModes.push('Bearer Token')
    const authStatus = authModes.length > 0 ? authModes.join(' + ') : 'NO AUTH (public)'

    console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   Tether MCP Server                                        ║
║   Remote Obsidian vault access for Claude Mobile           ║
║                                                            ║
║   Auth: ${authStatus.padEnd(48)}║
║                                                            ║
║   Endpoints:                                               ║
║   - POST /mcp     MCP protocol endpoint                    ║
║   - GET  /mcp     Server info                              ║
║   - GET  /health  Health check                             ║
${oauthEndpoints}
╚════════════════════════════════════════════════════════════╝
`)
}
