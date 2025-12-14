/**
 * Tether MCP Server - Entry point
 *
 * A remote MCP server that gives Claude Mobile read/write access
 * to your Obsidian vault via GitHub.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createVaultManagerFromEnv, VaultManager } from "./vault/index.js";
import { createMcpServer } from "./mcp/index.js";

const app = new Hono();

// Middleware
app.use("*", logger());
app.use("*", cors());

// Health check
app.get("/health", (c) => {
  return c.json({ status: "ok", service: "tether-mcp" });
});

// Global vault manager instance
let vaultManager: VaultManager | null = null;

async function getVaultManager(): Promise<VaultManager> {
  if (!vaultManager) {
    vaultManager = createVaultManagerFromEnv();
    await vaultManager.initialize();
  }
  return vaultManager;
}

// MCP endpoint - Streamable HTTP transport
app.post("/mcp", async (c) => {
  try {
    const vault = await getVaultManager();
    const mcpServer = createMcpServer(vault);

    // Sync on session connect
    await vault.onSessionConnect();

    // Create transport for this request
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Stateless for MVP
    });

    // Connect the server to the transport
    await mcpServer.connect(transport);

    // Handle the request
    const body = await c.req.json();
    const response = await transport.handleRequest(body);

    return c.json(response);
  } catch (error) {
    console.error("[mcp] Error handling request:", error);
    return c.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: (error as Error).message,
        },
        id: null,
      },
      500
    );
  }
});

// MCP endpoint for GET (capability discovery)
app.get("/mcp", (c) => {
  return c.json({
    name: "tether",
    version: "0.1.0",
    description: "Remote MCP server for Obsidian vault access via GitHub",
  });
});

// Start server
const port = parseInt(process.env.PORT || "3000", 10);

console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   Tether MCP Server                                        ║
║   Remote Obsidian vault access for Claude Mobile           ║
║                                                            ║
║   Endpoints:                                               ║
║   - POST /mcp     MCP protocol endpoint                    ║
║   - GET  /mcp     Server info                              ║
║   - GET  /health  Health check                             ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
`);

// Initialize vault on startup
getVaultManager()
  .then(() => {
    console.log(`[server] Listening on port ${port}`);
  })
  .catch((err) => {
    console.error("[server] Failed to initialize vault:", err);
    process.exit(1);
  });

export default {
  port,
  fetch: app.fetch,
};
