# Tether

Cloud-hosted MCP server that gives Claude Mobile read/write access to your Obsidian vault via GitHub.

## How It Works

Your Obsidian vault lives in a GitHub repo. Tether clones it, exposes file operations (read, write, search) as MCP tools, and syncs changes back.

## Quick Start

```bash
bun install
cp packages/mcp/.env.example packages/mcp/.env
# Add your GITHUB_REPO_URL and GITHUB_PAT to .env
bun dev:mcp
```

Test with [MCP Inspector](https://github.com/modelcontextprotocol/inspector): connect to `http://localhost:3000/mcp`

## Deploy

Deploy to Railway with a volume at `/data/vault`. See [docs/PLAN.md](docs/PLAN.md) for details.

## License

MIT
