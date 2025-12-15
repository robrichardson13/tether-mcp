# Tether

A remote MCP server that gives Claude Mobile read/write access to your Obsidian vault via GitHub.

## Problem

When using Claude Code on desktop, it has full filesystem access to your Obsidian vault—it can read, write, search, and understand your entire knowledge base. On Claude Mobile, you have no vault access. The conversation is disconnected from your actual notes.

Existing Obsidian MCP servers require a local Obsidian instance running with a REST API plugin. That's useless for mobile since your laptop isn't always on.

## Solution

Tether is a cloud-hosted MCP server that:
1. Clones your Obsidian vault from GitHub to a persistent volume
2. Exposes file operations (read, write, edit, search) as MCP tools
3. Syncs changes back to GitHub
4. Works with Claude Mobile's remote MCP connector support

## Architecture

```
Claude Mobile
    │
    │ MCP over HTTP
    ▼
┌─────────────────────────────────────────────────────────────┐
│  Railway                                                    │
│                                                             │
│  ┌─────────────┐                                           │
│  │ MCP Server  │                                           │
│  │ (Hono)      │                                           │
│  │ Port 3000   │                                           │
│  └──────┬──────┘                                           │
│         │                                                   │
│         ▼                                                   │
│  ┌─────────────┐                                           │
│  │ Volume      │                                           │
│  │ /data/vault │ ← Git clone stored here                   │
│  └─────────────┘                                           │
│         │                                                   │
└─────────│───────────────────────────────────────────────────┘
          │
          │ git pull / push
          ▼
      GitHub Repo
      (Your Obsidian Vault)
```

## MCP Tools

| Tool | Description |
|------|-------------|
| `read_file` | Read a file with optional line range |
| `write_file` | Create or overwrite a file |
| `edit_file` | Surgical string replacement |
| `list_directory` | List files and folders |
| `glob` | Find files matching a pattern |
| `grep` | Search file contents with regex |

## Quick Start

### Prerequisites

- [Bun](https://bun.sh) installed
- Git installed
- A GitHub repository with your Obsidian vault
- A GitHub Personal Access Token with `repo` scope

### Local Development

```bash
# Clone this repo
git clone https://github.com/yourusername/tether.git
cd tether

# Install dependencies
bun install

# Configure environment
cp packages/mcp/.env.example packages/mcp/.env.local
# Edit packages/mcp/.env.local with your GitHub repo URL and PAT

# Run the MCP server
bun run dev:mcp
```

### Environment Variables

```bash
# Required
GITHUB_REPO_URL=https://github.com/username/obsidian-vault.git
GITHUB_PAT=ghp_xxxxxxxxxxxx  # Personal access token with repo scope

# Optional
VAULT_PATH=./data/vault      # Where to clone (default: /data/vault)
PORT=3000                    # Server port (default: 3000)
```

### Testing with MCP Inspector

```bash
# Install MCP inspector
npx @modelcontextprotocol/inspector

# Connect to http://localhost:3000/mcp
```

## Deploy to Railway

1. Create a new Railway project
2. Add a service from this GitHub repo
3. Set environment variables:
   - `GITHUB_REPO_URL`
   - `GITHUB_PAT`
   - `VAULT_PATH=/data/vault`
   - `PORT=3000`
4. Add a volume mounted at `/data/vault`
5. Deploy

## Connect to Claude Mobile

1. Get your Railway service URL (e.g., `tether-mcp-production.up.railway.app`)
2. In Claude Mobile: Settings → Connectors → Add Custom Connector
3. Enter URL: `https://tether-mcp-production.up.railway.app/mcp`
4. Test with: "List the files in my vault"

## Project Structure

```
tether/
├── package.json              # Workspace root
├── bunfig.toml               # Bun configuration
├── docker-compose.yml        # Local dev (Postgres for future)
├── Dockerfile.mcp            # MCP server Dockerfile
│
├── packages/
│   ├── mcp/                  # MCP Server (MVP)
│   │   ├── src/
│   │   │   ├── index.ts      # Hono entry point
│   │   │   ├── mcp/
│   │   │   │   ├── server.ts # MCP protocol handler
│   │   │   │   └── tools/    # Tool implementations
│   │   │   └── vault/
│   │   │       ├── manager.ts # Git operations
│   │   │       └── git.ts    # Git command wrappers
│   │   ├── Dockerfile
│   │   └── railway.json
│   │
│   ├── api/                  # API Server (future)
│   ├── console/              # Web Console (future)
│   └── db/                   # Prisma schema (future)
```

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Bun |
| MCP Server | TypeScript + Hono |
| Deployment | Railway |
| Storage | Railway Volumes |

## Roadmap

- [x] MVP: Single-user MCP server
- [ ] Multi-user support with OAuth
- [ ] Web console for vault management
- [ ] Billing with Stripe

## License

MIT
