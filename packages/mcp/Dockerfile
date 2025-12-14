FROM oven/bun:1-alpine

# Install git for clone/pull/push operations
RUN apk add --no-cache git

# Install ripgrep for fast grep (optional, falls back to JS implementation)
RUN apk add --no-cache ripgrep

WORKDIR /app

# Copy workspace root files
COPY package.json bunfig.toml ./
COPY packages/mcp/package.json ./packages/mcp/

# Install dependencies
RUN bun install --frozen-lockfile || bun install

# Copy MCP source
COPY packages/mcp ./packages/mcp

# Build
RUN bun build packages/mcp/src/index.ts --outdir=packages/mcp/dist --target=bun

WORKDIR /app/packages/mcp

# Create vault directory
RUN mkdir -p /data/vault

EXPOSE 3000

CMD ["bun", "run", "dist/index.js"]
