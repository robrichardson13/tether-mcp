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
│   │   │   │   └── tools/    # Tool implementations (read_file, write_file, etc.)
│   │   │   └── vault/
│   │   │       ├── index.ts  # VaultManager for git operations
│   │   │       └── git.ts    # Git command wrappers
│   │   ├── Dockerfile
│   │   └── railway.json
│   ├── api/           # API Server (future - Phase 2)
│   ├── console/       # Web Console (future - Phase 3)
│   └── db/            # Prisma schema (future - Phase 2)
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

The server exposes 6 file operation tools:

1. **read_file** - Read file with optional line range
2. **write_file** - Create/overwrite file (commits + pushes to GitHub)
3. **edit_file** - Surgical string replacement (commits + pushes)
4. **list_directory** - List files/folders with metadata
5. **glob** - Find files by pattern (e.g., `**/*.md`)
6. **grep** - Search contents with regex

All tools operate on paths relative to vault root. Never use absolute paths.

## Architecture Notes

- **Git sync flow**: Clone on startup → Pull on session connect → Pull before writes → Commit + Push after writes
- **Path security**: All file paths are validated to prevent traversal outside vault root
- **MCP transport**: Uses Streamable HTTP transport via Hono (`POST /mcp`)
- **Health check**: `GET /health` endpoint for Railway

## Environment Variables

```bash
GITHUB_REPO_URL=https://github.com/user/vault.git  # Required
GITHUB_PAT=ghp_xxxxx                                # Required - repo scope
VAULT_PATH=/data/vault                              # Default: /data/vault
PORT=3000                                           # Default: 3000
```

## Code Patterns

### MCP Tool Registration

Tools are registered in `packages/mcp/src/mcp/server.ts` using the MCP SDK:

```typescript
server.tool(
  "tool_name",
  "Description of what the tool does",
  {
    param: z.string().describe("Parameter description"),
  },
  async ({ param }) => {
    // Implementation - return content or isError
  }
);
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

Use `VaultManager` from `packages/mcp/src/vault/index.ts` for all git operations. It handles:
- Clone/pull on initialization
- Pull with rebase before writes
- Commit and push after writes

## Testing

Tests are organized in `packages/mcp/src/__tests__/` with subdirectories:
- `tools/` - Unit tests for each MCP tool
- `vault/` - Tests for git operations and VaultManager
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
