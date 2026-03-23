# CLAUDE.md

This file provides guidance to Claude Code when working on this codebase.

## Project Overview

Tether is a cloud-hosted MCP (Model Context Protocol) server that gives Claude Mobile read/write access to Obsidian vaults via GitHub. It solves the problem of accessing your knowledge base from Claude Mobile by syncing an Obsidian vault through Git.

**Current state**: MVP implemented with single-user support. Multi-user auth, database, and billing are planned for future phases.

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Bun (not Node.js) |
| Package Manager | Bun workspaces (not npm/yarn) |
| MCP Server | TypeScript + Hono |
| Database | PostgreSQL + Prisma (future) |
| Deployment | Railway with Volumes |

## Project Structure

```
tether/
├── packages/
│   ├── mcp/           # MCP Server (active - MVP)
│   │   ├── src/
│   │   │   ├── index.ts      # Hono entry point
│   │   │   ├── mcp/
│   │   │   │   ├── server.ts # MCP protocol handler, tool registration
│   │   │   │   └── tools/    # Tool definitions + handlers/ subdirectory
│   │   │   ├── oauth/        # OAuth/JWT auth (middleware, routes, JWT utils)
│   │   │   ├── storage/      # StorageProvider interface abstraction
│   │   │   └── vault/
│   │   │       ├── manager.ts      # VaultManager (single repo)
│   │   │       ├── multi-manager.ts # MultiVaultManager (multi-repo)
│   │   │       ├── factory.ts      # Auto-detects single vs multi-repo
│   │   │       ├── git.ts          # Git command wrappers
│   │   │       └── types.ts        # VaultConfig types
│   │   ├── Dockerfile
│   │   └── railway.json
│   ├── api/           # API Server (future - Phase 2)
│   ├── console/       # Web Console (future - Phase 3)
│   └── db/            # Prisma schema (future - Phase 2)
├── scripts/
│   └── check.ts       # Local CI runner (parallel checks)
├── docs/
│   └── PLAN.md        # Detailed project plan and specifications
├── docker-compose.yml # Local dev (Postgres only)
└── bunfig.toml
```

## Common Commands

```bash
# Install dependencies (from repo root)
bun install

# Run MCP server in development
bun run dev:mcp

# Dev server logs (if VS Code task is running)
# Logs are written to .logs/mcp.log with timestamps

# Build MCP server
bun run build:mcp

# Type checking
bun run typecheck

# Run tests
bun run test

# Linting
bun run lint
bun run lint:fix

# Formatting
bun run format
bun run format:check

# Run from package directory
cd packages/mcp && bun run dev
```

**VS Code**: The workspace includes a task that auto-starts the dev server on folder open. If running, logs are written to `.logs/mcp.log` with timestamps (ANSI codes stripped).

## MCP Tools

The server exposes 10 file operation tools:

1. **read_file** - Read file with optional line range
2. **write_file** - Create/overwrite file (commits + pushes to GitHub)
3. **edit_file** - Surgical string replacement (commits + pushes)
4. **delete_file** - Delete a file (commits + pushes)
5. **move_file** - Move/rename a file or directory (supports cross-repo)
6. **copy_file** - Copy a file or directory (supports cross-repo)
7. **create_directory** - Create a new directory
8. **list_directory** - List files/folders with metadata
9. **glob** - Find files by pattern (e.g., `**/*.md`)
10. **grep** - Search contents with regex (supports inline flags like `(?i)`)

All tools operate on paths relative to vault root. Never use absolute paths.

## Architecture Notes

- **Git sync flow**: Clone on startup → Pull on session connect → Pull before writes → Commit + Push after writes
- **Multi-repo support**: `GITHUB_REPO_URLS` (comma-separated) enables MultiVaultManager with virtual filesystem (each repo as a top-level folder). Factory in `vault/factory.ts` auto-detects mode.
- **Storage abstraction**: Tools depend on `StorageProvider` interface (in `storage/types.ts`), not git directly. Extended interfaces: `MoveCapableProvider`, `CopyCapableProvider`.
- **Auth**: Supports OAuth (JWT access/refresh tokens), static Bearer token (`MCP_AUTH_TOKEN`), or public mode. Auth mode auto-detected from env vars.
- **Path security**: All file paths are validated to prevent traversal outside vault root
- **MCP transport**: Uses Streamable HTTP transport via Hono (`POST /mcp`)
- **Health check**: `GET /health` endpoint for Railway

## Environment Variables

```bash
# Storage (one of REPO_URL or REPO_URLS required)
GITHUB_REPO_URL=https://github.com/user/vault.git   # Single-repo mode
GITHUB_REPO_URLS=url1,url2                           # Multi-repo mode (comma-separated)
GITHUB_PAT=ghp_xxxxx                                 # Required - repo scope
VAULT_PATH=/data/vault                               # Default: /data/vault
PORT=3000                                            # Default: 3000

# Auth (all optional - if none set, server runs public)
MCP_AUTH_TOKEN=secret                                 # Static bearer token auth
OAUTH_CLIENT_ID=...                                   # OAuth mode (JWT-based)
OAUTH_CLIENT_SECRET=...
JWT_SECRET=...
```

## Code Patterns

### MCP Tool Registration

Tools use a two-layer pattern: definitions in `tools/` and handlers in `tools/handlers/`. Registration is automatic via `allTools` array in `server.ts`:

```typescript
// tools/handlers/my_tool.ts - Define tool config + handler factory
export const myTool: ToolDefinition = {
  name: 'my_tool',
  config: { description: '...', inputSchema: { ... }, annotations: { ... } },
  handler: (storage: StorageProvider) => async ({ param }) => {
    // Implementation - return content or isError
  },
}
```

### Error Handling

Return MCP-compliant errors:
```typescript
return {
  isError: true,
  content: [{ type: "text", text: "Error message" }],
};
```

### Git Operations

Use `VaultManager` from `packages/mcp/src/vault/manager.ts` (single-repo) or `MultiVaultManager` from `multi-manager.ts` for all git operations. The factory in `vault/factory.ts` creates the right one based on env vars. Both implement `StorageProvider` and handle:
- Clone/pull on initialization
- Pull with rebase before writes (mutex-protected, staleness detection)
- Commit and push after writes (retry with exponential backoff)

## Testing

Tests are organized in `packages/mcp/src/__tests__/` with subdirectories:
- `tools/` - Unit tests for each MCP tool
- `vault/` - Tests for git operations, VaultManager, and MultiVaultManager
- `oauth/` - OAuth flow, JWT, middleware, and route tests
- `integration/` - HTTP and MCP protocol integration tests
- `security/` - Security-focused tests (symlink attacks, path traversal)

```bash
# Run all tests
bun run test

# Run tests in watch mode
cd packages/mcp && bun run test:watch

# Manual testing with MCP Inspector
npx @modelcontextprotocol/inspector
# Connect to http://localhost:3000/mcp
```

## CI/CD

### Local CI (Run Before Committing)

**Always run the local CI checks before committing and creating a PR** to ensure all checks pass:

```bash
bun run check
```

The check script runs the following checks in parallel:
1. Type check (`bun run typecheck`)
2. Lint (`bun run lint`)
3. Format check (`bun run format:check`)
4. Tests (`bun run test`)
5. Build (`bun run build:mcp`)

If formatting fails, run `bun run format` to auto-fix issues.

### GitHub Actions

GitHub Actions workflows run on every push/PR:
- **build.yml** - Build the MCP server
- **test.yml** - Run unit tests
- **typecheck.yml** - TypeScript type checking
- **lint.yml** - ESLint checks
- **format.yml** - Prettier formatting checks

## Deployment

Deployed to Railway with:
- Dockerfile at `packages/mcp/Dockerfile`
- Volume mounted at `/data/vault` for persistent git clone
- Health check at `/health`

## Development Phases

- **Phase 1 (MVP)**: Single-user MCP server - COMPLETE
- **Phase 2**: Multi-user with PostgreSQL, OAuth, API server
- **Phase 3**: Web console (React + Vite)
- **Phase 4**: Billing with Stripe

See `docs/PLAN.md` for detailed specifications.
