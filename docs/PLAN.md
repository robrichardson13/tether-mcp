# Tether

A remote MCP server that gives Claude Mobile read/write access to your Obsidian vault via GitHub.

## Problem

When using Claude Code on desktop, it has full filesystem access to my Obsidian vault—it can read, write, search, and understand my entire knowledge base. On Claude Mobile, I have no vault access. The conversation is disconnected from my actual notes.

Existing Obsidian MCP servers require a local Obsidian instance running with a REST API plugin. That's useless for mobile since my laptop isn't always on.

## Solution

Tether is a cloud-hosted MCP server that:
1. Clones your Obsidian vault from GitHub to a persistent volume
2. Exposes file operations (read, write, edit, search) as MCP tools
3. Syncs changes back to GitHub
4. Works with Claude Mobile's remote MCP connector support

## Architecture Overview

```
Claude Mobile
    │
    │ MCP over HTTP (OAuth)
    ▼
┌─────────────────────────────────────────────────────────┐
│  Railway                                                │
│                                                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐     │
│  │ MCP Server  │  │ API Server  │  │ Console     │     │
│  │ (Hono)      │  │ (Hono)      │  │ (Vite+React)│     │
│  │ Port 3000   │  │ Port 3001   │  │ Port 5173   │     │
│  └──────┬──────┘  └──────┬──────┘  └─────────────┘     │
│         │                │                              │
│         │                ▼                              │
│         │         ┌─────────────┐                       │
│         │         │ PostgreSQL  │                       │
│         │         │ - users     │                       │
│         │         │ - vaults    │                       │
│         │         │ - billing   │                       │
│         │         └─────────────┘                       │
│         │                                               │
│         ▼                                               │
│  ┌─────────────┐                                        │
│  │ Volume      │                                        │
│  │ /data/vaults│ ← Git clones stored here              │
│  └─────────────┘                                        │
│         │                                               │
└─────────│───────────────────────────────────────────────┘
          │
          │ git pull / push
          ▼
      GitHub Repo
      (User's Obsidian Vault)
          │
          │ git sync
          ▼
    Local Obsidian / Working Copy / etc.
```

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Bun (not Node) |
| Package manager | Bun (not npm/yarn) |
| MCP Server | TypeScript + Hono |
| API Server | TypeScript + Hono |
| Console | Vite + React + TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Monorepo | Bun workspaces |
| Deployment | Railway |
| Storage | Railway Volumes |

## Project Structure

```
tether/
├── package.json              # Workspace root
├── bunfig.toml               # Bun configuration
├── docker-compose.yml        # Local dev (Postgres only)
├── README.md
│
├── packages/
│   ├── mcp/                  # MCP Server
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── Dockerfile
│   │   ├── railway.json
│   │   └── src/
│   │       ├── index.ts          # Entry point, Hono app
│   │       ├── mcp/
│   │       │   ├── server.ts     # MCP protocol handler
│   │       │   ├── types.ts      # MCP types
│   │       │   └── tools/
│   │       │       ├── index.ts
│   │       │       ├── read_file.ts
│   │       │       ├── write_file.ts
│   │       │       ├── edit_file.ts
│   │       │       ├── list_directory.ts
│   │       │       ├── glob.ts
│   │       │       └── grep.ts
│   │       └── vault/
│   │           ├── manager.ts    # Clone, pull, push operations
│   │           ├── git.ts        # Git command wrappers
│   │           └── types.ts
│   │
│   ├── api/                  # API Server (future)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── Dockerfile
│   │   ├── railway.json
│   │   └── src/
│   │       └── index.ts
│   │
│   ├── console/              # Web Console (future)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── Dockerfile
│   │   ├── railway.json
│   │   ├── vite.config.ts
│   │   └── src/
│   │       └── main.tsx
│   │
│   └── db/                   # Shared Prisma schema
│       ├── package.json
│       ├── schema.prisma
│       └── migrations/
│
└── .github/
    └── workflows/            # CI/CD (future)
```

---

# MVP Scope

The MVP is intentionally minimal: just the MCP server with environment-driven configuration for a single vault. No auth, no database, no frontend.

## MVP Goal

Test the core hypothesis: Can Claude Mobile effectively read/write an Obsidian vault through this MCP server?

## MVP Features

- [x] MCP server running on Hono
- [x] Git clone on startup (env-configured repo)
- [x] Git pull on session connect
- [x] Git commit + push on writes
- [x] All 6 file operation tools
- [x] Local development without containers
- [x] Railway deployment with volume

## MVP Non-Features (Future)

- [ ] Multi-user support
- [ ] OAuth authentication
- [ ] Database / user accounts
- [ ] Web console
- [ ] Billing / Stripe
- [ ] Conflict resolution UI

---

# MCP Server Specification

## Environment Variables (MVP)

```bash
# Required
GITHUB_REPO_URL=https://github.com/username/obsidian-vault.git
GITHUB_PAT=ghp_xxxxxxxxxxxx  # Personal access token with repo scope

# Optional
VAULT_PATH=/data/vault        # Where to clone (default: /data/vault)
PORT=3000                     # Server port (default: 3000)
```

## MCP Transport

Use Streamable HTTP transport (not SSE, which is deprecated).

The MCP SDK handles most of this. Hono routes:
- `POST /mcp` — Main MCP endpoint (JSON-RPC)
- `GET /health` — Health check for Railway

## Tool Definitions

All tools operate on paths relative to vault root. Never expose absolute paths to Claude.

### 1. read_file

Read a file's contents with optional line range.

```typescript
// Input
interface ReadFileInput {
  file_path: string;   // Relative to vault root, e.g., "notes/project.md"
  offset?: number;     // Starting line (1-indexed, default: 1)
  limit?: number;      // Max lines to return (default: 2000)
}

// Output
interface ReadFileOutput {
  content: string;     // File content with line numbers (cat -n format)
  total_lines: number;
  truncated: boolean;
}

// Line format: "   1\tFirst line of file"
// (spaces + line number + tab + content, matching Claude Code)
```

Implementation:
- Read file from local clone
- Apply offset/limit
- Format with line numbers
- Return content

### 2. write_file

Create a new file or completely overwrite an existing file.

```typescript
// Input
interface WriteFileInput {
  file_path: string;   // Relative path
  content: string;     // Complete file content
}

// Output
interface WriteFileOutput {
  success: boolean;
  sha: string;         // Git commit SHA
}
```

Implementation:
- `git pull --rebase` first (catch external changes)
- Write content to file (create directories if needed)
- `git add <file>`
- `git commit -m "Update <file_path> via Tether"`
- `git push`
- Return commit SHA

### 3. edit_file

Surgical string replacement within a file.

```typescript
// Input
interface EditFileInput {
  file_path: string;
  old_string: string;  // Exact text to find
  new_string: string;  // Replacement text
  replace_all?: boolean; // Replace all occurrences (default: false)
}

// Output
interface EditFileOutput {
  success: boolean;
  replacements: number;
  sha: string;
}
```

Implementation:
- Read file content
- If `replace_all`: replace all occurrences
- If not `replace_all`: verify `old_string` appears exactly once, error if not
- Verify `old_string !== new_string`
- Write modified content
- Git commit + push (same as write_file)

### 4. list_directory

List files and folders in a directory.

```typescript
// Input
interface ListDirectoryInput {
  path?: string;       // Relative path (default: vault root "")
  recursive?: boolean; // Include subdirectories (default: false)
}

// Output
interface ListDirectoryOutput {
  entries: DirectoryEntry[];
}

interface DirectoryEntry {
  name: string;        // File/folder name
  type: 'file' | 'directory';
  path: string;        // Full relative path from vault root
  modified_at: string; // ISO timestamp
  size?: number;       // Bytes (files only)
}
```

Implementation:
- Use `fs.readdir` with `withFileTypes`
- If recursive, walk subdirectories
- Get stats for each entry
- Sort: directories first, then alphabetically

### 5. glob

Find files matching a glob pattern.

```typescript
// Input
interface GlobInput {
  pattern: string;     // Glob pattern, e.g., "**/*.md"
  path?: string;       // Base directory (default: vault root)
}

// Output
interface GlobOutput {
  files: FileMatch[];
}

interface FileMatch {
  path: string;        // Relative path from vault root
  modified_at: string; // ISO timestamp
  size: number;        // Bytes
}
```

Implementation:
- Use a glob library (fast-glob or Bun's built-in glob)
- Return matches sorted by modified_at descending (most recent first)

### 6. grep

Search file contents using regex.

```typescript
// Input
interface GrepInput {
  pattern: string;      // Regex pattern
  path?: string;        // Directory to search (default: vault root)
  include?: string;     // Glob filter, e.g., "*.md"
  ignore_case?: boolean;
  context_lines?: number; // Lines before/after match (default: 0)
}

// Output
interface GrepOutput {
  matches: GrepMatch[];
  truncated: boolean;   // True if results were limited
}

interface GrepMatch {
  file: string;         // Relative path
  line_number: number;
  content: string;      // Matching line (with context if requested)
}
```

Implementation:
- Option A: Shell out to `ripgrep` (rg) if available — faster, better regex
- Option B: Use Node/Bun to read files and match — more portable
- Recommend Option A for production, Option B as fallback
- Limit results to prevent huge responses (e.g., max 100 matches)

---

# Vault Manager

The vault manager handles git operations. Key behaviors:

## On Server Startup

```typescript
async function initializeVault(): Promise<void> {
  const vaultPath = process.env.VAULT_PATH || '/data/vault';

  if (await exists(vaultPath + '/.git')) {
    // Already cloned, just pull latest
    await git.pull(vaultPath);
  } else {
    // Fresh clone
    await git.clone(process.env.GITHUB_REPO_URL, vaultPath);
  }
}
```

## On MCP Session Connect

```typescript
async function onSessionConnect(): Promise<void> {
  // Pull latest changes (someone may have edited via Obsidian)
  await git.pull(vaultPath);
}
```

## On Write Operations

```typescript
async function commitAndPush(filePath: string, message: string): Promise<string> {
  // Pull first to catch any external changes
  await git.pull(vaultPath, { rebase: true });

  // Stage and commit
  await git.add(vaultPath, filePath);
  const sha = await git.commit(vaultPath, message);

  // Push
  await git.push(vaultPath);

  return sha;
}
```

## Git Authentication

For GitHub, use the PAT in the clone URL:
```
https://<PAT>@github.com/username/repo.git
```

Or configure git credentials in the container.

---

# Local Development

## Prerequisites

- Bun installed (`curl -fsSL https://bun.sh/install | bash`)
- Git installed
- A GitHub repo with your Obsidian vault
- A GitHub PAT with `repo` scope

## Setup

```bash
# Clone tether
git clone https://github.com/yourname/tether.git
cd tether

# Install dependencies
bun install

# Create .env.local in packages/mcp/
cat > packages/mcp/.env.local << EOF
GITHUB_REPO_URL=https://github.com/yourname/obsidian-vault.git
GITHUB_PAT=ghp_xxxxxxxxxxxx
VAULT_PATH=./data/vault
PORT=3000
EOF

# Run MCP server
cd packages/mcp
bun run dev
```

No Docker needed for local dev. Git commands run directly on your machine.

## Testing with MCP Inspector

```bash
# Install MCP inspector
npx @modelcontextprotocol/inspector

# Connect to http://localhost:3000/mcp
```

---

# Railway Deployment

## MCP Service Configuration

### Dockerfile (packages/mcp/Dockerfile)

```dockerfile
FROM oven/bun:1-alpine

# Install git for clone/pull/push operations
RUN apk add --no-cache git

# Install ripgrep for fast grep
RUN apk add --no-cache ripgrep

WORKDIR /app

# Copy workspace files
COPY package.json bunfig.toml ./
COPY packages/mcp/package.json ./packages/mcp/

# Install dependencies
RUN bun install --frozen-lockfile

# Copy source
COPY packages/mcp ./packages/mcp

# Build
RUN bun build packages/mcp/src/index.ts --outdir=packages/mcp/dist --target=bun

WORKDIR /app/packages/mcp

# Create vault directory
RUN mkdir -p /data/vault

EXPOSE 3000

CMD ["bun", "run", "dist/index.js"]
```

### railway.json (packages/mcp/railway.json)

```json
{
  "$schema": "https://railway.app/railway.schema.json",
  "build": {
    "builder": "DOCKERFILE",
    "dockerfilePath": "Dockerfile"
  },
  "deploy": {
    "startCommand": "bun run dist/index.js",
    "healthcheckPath": "/health",
    "healthcheckTimeout": 30,
    "restartPolicyType": "ON_FAILURE"
  }
}
```

## Railway Setup Steps

1. Create new Railway project
2. Add service from GitHub repo
3. Set root directory to `packages/mcp`
4. Add environment variables:
   - `GITHUB_REPO_URL`
   - `GITHUB_PAT`
   - `VAULT_PATH=/data/vault`
   - `PORT=3000`
5. Add volume mounted at `/data/vault`
6. Deploy

## Volume Configuration

- Mount path: `/data/vault`
- Size: Start with 1GB, increase if needed
- Railway volumes persist across deploys and restarts

---

# Future Iterations

After MVP is validated, build out in this order:

## Phase 2: Multi-User Foundation
- Add PostgreSQL service
- Prisma schema for users, vaults
- API server with basic CRUD
- User signup (no billing yet)
- OAuth flow for MCP (GitHub OAuth)

## Phase 3: Web Console
- React frontend
- Dashboard: connected vaults, recent activity
- Vault configuration UI
- GitHub App installation flow

## Phase 4: Billing
- Stripe integration
- Subscription management
- Usage tracking
- Free tier limits

## Phase 5: Polish
- Conflict detection and resolution
- Real-time sync status
- Multiple vaults per user
- Team/shared vaults

---

# Database Schema (Future Reference)

For when you add PostgreSQL:

```prisma
// packages/db/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id            String   @id @default(cuid())
  email         String   @unique
  githubId      String   @unique
  githubToken   String   // Encrypted
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  vaults        Vault[]
  subscription  Subscription?
}

model Vault {
  id            String   @id @default(cuid())
  userId        String
  user          User     @relation(fields: [userId], references: [id])
  name          String
  repoUrl       String
  branch        String   @default("main")
  lastSyncAt    DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  @@unique([userId, repoUrl])
}

model Subscription {
  id            String   @id @default(cuid())
  userId        String   @unique
  user          User     @relation(fields: [userId], references: [id])
  stripeId      String   @unique
  status        String   // active, canceled, past_due
  plan          String   // free, pro
  currentPeriodEnd DateTime
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}
```

---

# Implementation Notes

## MCP SDK Usage

Use `@modelcontextprotocol/sdk` for protocol handling:

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const server = new McpServer({
  name: "tether",
  version: "0.1.0",
});

server.tool(
  "read_file",
  "Read a file from the vault",
  {
    file_path: z.string().describe("Path relative to vault root"),
    offset: z.number().optional().describe("Starting line (1-indexed)"),
    limit: z.number().optional().describe("Max lines to return"),
  },
  async ({ file_path, offset, limit }) => {
    // Implementation
  }
);
```

## Hono Integration

Hono serves the MCP endpoint:

```typescript
import { Hono } from "hono";

const app = new Hono();

app.get("/health", (c) => c.json({ status: "ok" }));

app.post("/mcp", async (c) => {
  // Pass to MCP server handler
});

export default app;
```

## Error Handling

Return MCP-compliant errors:

```typescript
{
  isError: true,
  content: [
    {
      type: "text",
      text: "File not found: notes/missing.md"
    }
  ]
}
```

## Path Security

Always validate paths stay within vault:

```typescript
function validatePath(filePath: string): string {
  const resolved = path.resolve(vaultPath, filePath);
  if (!resolved.startsWith(vaultPath)) {
    throw new Error("Path traversal not allowed");
  }
  return resolved;
}
```

---

# Testing Checklist

Before considering MVP complete:

- [ ] Can read a markdown file
- [ ] Can write a new file (appears in GitHub)
- [ ] Can edit an existing file (change pushed to GitHub)
- [ ] Can list directory contents
- [ ] Can glob for `**/*.md`
- [ ] Can grep for text across files
- [ ] Git pull picks up external changes
- [ ] Works with Claude Mobile via custom connector
- [ ] Survives Railway restart (volume persists)
- [ ] Health check endpoint works

---

# Connect to Claude Mobile

Once deployed to Railway:

1. Get your Railway service URL (e.g., `tether-mcp-production.up.railway.app`)
2. In Claude Mobile: Settings → Connectors → Add Custom Connector
3. Enter URL: `https://tether-mcp-production.up.railway.app/mcp`
4. Test with: "List the files in my vault"

Note: For MVP without OAuth, you may need to use a tool like `mcp-remote` as a proxy, or temporarily allow unauthenticated access. Full OAuth implementation comes in Phase 2.

---

# References

- MCP Protocol: https://modelcontextprotocol.io
- MCP TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk
- Hono: https://hono.dev
- Bun: https://bun.sh
- Railway: https://docs.railway.app
- Prisma: https://www.prisma.io/docs
