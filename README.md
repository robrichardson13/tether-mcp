# Tether

Cloud-hosted MCP server that gives Claude read/write access to your Obsidian vault via GitHub.

Claude Mobile and Claude Code can't access your local files. Tether bridges that gap by cloning your Obsidian vault from GitHub, exposing file operations as [MCP](https://modelcontextprotocol.io/) tools, and syncing changes back automatically.

## How It Works

```
Obsidian  <-->  GitHub  <-->  Tether MCP Server  <-->  Claude
  (edit)        (sync)       (clone, pull, push)       (read/write via MCP)
```

1. Your Obsidian vault lives in a GitHub repo (use the [Obsidian Git](https://github.com/Vinzent03/obsidian-git) plugin to sync)
2. Tether clones the repo and exposes 10 file operation tools via MCP
3. When Claude makes changes, Tether commits and pushes them back to GitHub

## Features

| Tool | Description |
|------|-------------|
| `read_file` | Read file contents with optional line range |
| `write_file` | Create or overwrite files |
| `edit_file` | Surgical find-and-replace edits |
| `delete_file` | Delete files |
| `move_file` | Move or rename files and directories |
| `copy_file` | Copy files and directories |
| `create_directory` | Create directories |
| `list_directory` | List files and folders with metadata |
| `glob` | Find files by pattern (e.g., `**/*.md`) |
| `grep` | Search file contents with regex |

All write operations automatically commit and push to GitHub. Multi-repo mode supports cross-repo move and copy operations.

## Prerequisites

- [Bun](https://bun.sh/) (v1.1+)
- [Git](https://git-scm.com/)
- A GitHub [Personal Access Token](https://github.com/settings/tokens) with `repo` scope
- An Obsidian vault stored in a GitHub repository

## Quick Start

```bash
git clone https://github.com/robrichardson13/tether.git
cd tether
bun install
cp packages/mcp/.env.example packages/mcp/.env
```

Edit `packages/mcp/.env` with your GitHub repo URL and PAT:

```env
GITHUB_REPO_URL=https://github.com/your-username/your-vault.git
GITHUB_PAT=ghp_your_token_here
```

Start the dev server:

```bash
bun run dev:mcp
```

Test with [MCP Inspector](https://github.com/modelcontextprotocol/inspector) -- connect to `http://localhost:3000/mcp`.

## Deploy to Railway

Railway is the easiest way to host Tether. Here's how to set it up:

### 1. Create a Railway Project

- Go to [railway.app](https://railway.app/) and create a new project
- Choose "Deploy from GitHub repo" and connect this repository
- Railway auto-detects the `railway.json` config and uses the Dockerfile

### 2. Add a Volume

- In your Railway service settings, go to **Volumes**
- Add a volume with mount path: `/data/vault`
- This persists the cloned repo across deploys so it doesn't re-clone every time

### 3. Set Environment Variables

In the Railway dashboard, add these variables:

| Variable | Value |
|----------|-------|
| `GITHUB_REPO_URL` | `https://github.com/you/your-vault.git` |
| `GITHUB_PAT` | Your GitHub PAT with `repo` scope |
| `VAULT_PATH` | `/data/vault` |

Plus an auth variable (see [Authentication](#authentication) below).

### 4. Deploy

Railway builds and deploys automatically. The health check at `/health` confirms it's running.

### 5. Connect Claude

Point Claude Mobile or Claude Code to your Tether URL:

```
https://your-app.up.railway.app/mcp
```

For Claude Code, add to your MCP config:

```json
{
  "mcpServers": {
    "tether": {
      "type": "streamable-http",
      "url": "https://your-app.up.railway.app/mcp",
      "headers": {
        "Authorization": "Bearer your-token-here"
      }
    }
  }
}
```

## Authentication

Tether supports three auth modes, auto-detected from environment variables:

### Public (no auth)

Don't set any auth variables. The `/mcp` endpoint is open. Fine for local development, not recommended for production.

### Static Bearer Token

Set `MCP_AUTH_TOKEN` to a secure random string. Clients authenticate with `Authorization: Bearer <token>`.

```bash
# Generate a token
openssl rand -hex 32
```

Best for Claude Code, which doesn't support OAuth discovery.

### OAuth (JWT-based)

Set all three variables for full OAuth support with JWT access/refresh tokens:

```env
OAUTH_CLIENT_ID=your-client-id
OAUTH_CLIENT_SECRET=your-client-secret
OAUTH_JWT_SECRET=your-jwt-secret-at-least-32-characters-long
```

This enables OAuth endpoints (`/oauth/authorize`, `/oauth/token`) and works with Claude Mobile's built-in OAuth flow. Access tokens expire in 15 minutes; refresh tokens last 30 days.

You can enable both static token and OAuth simultaneously -- set all four variables and either auth method will work.

## Multi-Repo Mode

To expose multiple GitHub repos as a unified filesystem, use `GITHUB_REPO_URLS` instead of `GITHUB_REPO_URL`:

```env
GITHUB_REPO_URLS=https://github.com/you/notes.git,https://github.com/you/docs.git
```

Each repo appears as a top-level folder:

```
notes/
  daily/2025-01-15.md
  projects/tether.md
docs/
  architecture.md
  api-reference.md
```

Move and copy operations work across repos.

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GITHUB_REPO_URL` | Yes* | -- | Single repo URL |
| `GITHUB_REPO_URLS` | Yes* | -- | Comma-separated repo URLs (multi-repo mode) |
| `GITHUB_PAT` | Yes | -- | GitHub PAT with `repo` scope |
| `VAULT_PATH` | No | `/data/vault` | Where repos are cloned locally |
| `PORT` | No | `3000` | Server port |
| `MCP_AUTH_TOKEN` | No | -- | Static bearer token for auth |
| `OAUTH_CLIENT_ID` | No | -- | OAuth client ID |
| `OAUTH_CLIENT_SECRET` | No | -- | OAuth client secret |
| `OAUTH_JWT_SECRET` | No | -- | JWT signing secret (min 32 chars) |

\* Set one of `GITHUB_REPO_URL` or `GITHUB_REPO_URLS`, not both.

See [`packages/mcp/.env.example`](packages/mcp/.env.example) for detailed descriptions.

## Development

```bash
# Dev server
bun run dev:mcp

# Run tests
bun run test

# Full CI check (typecheck + lint + format + test + build)
bun run check

# Individual checks
bun run typecheck
bun run lint
bun run format:check
bun run build:mcp

# Fix formatting
bun run format
```

### Project Structure

```
tether/
├── packages/
│   └── mcp/                 # MCP Server
│       ├── src/
│       │   ├── index.ts     # Hono server entry point
│       │   ├── mcp/         # MCP protocol + tool definitions
│       │   ├── oauth/       # OAuth/JWT authentication
│       │   ├── storage/     # StorageProvider interface
│       │   └── vault/       # Git operations + vault management
│       ├── Dockerfile
│       └── railway.json
```

## License

[MIT](LICENSE)
