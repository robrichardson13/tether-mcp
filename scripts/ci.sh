#!/usr/bin/env bash
set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Track failures
FAILED=()

echo -e "${YELLOW}=== Running Local CI Checks ===${NC}"
echo ""

# Change to repo root
cd "$(dirname "$0")/.."

# Type check
echo -e "${YELLOW}[1/5] Running type check...${NC}"
if bun run typecheck; then
    echo -e "${GREEN}✓ Type check passed${NC}"
else
    echo -e "${RED}✗ Type check failed${NC}"
    FAILED+=("typecheck")
fi
echo ""

# Lint
echo -e "${YELLOW}[2/5] Running ESLint...${NC}"
if bun run lint; then
    echo -e "${GREEN}✓ Lint passed${NC}"
else
    echo -e "${RED}✗ Lint failed${NC}"
    FAILED+=("lint")
fi
echo ""

# Format check
echo -e "${YELLOW}[3/5] Checking formatting...${NC}"
if bun run format:check; then
    echo -e "${GREEN}✓ Format check passed${NC}"
else
    echo -e "${RED}✗ Format check failed (run 'bun run format' to fix)${NC}"
    FAILED+=("format")
fi
echo ""

# Tests
echo -e "${YELLOW}[4/5] Running tests...${NC}"
if bun run test; then
    echo -e "${GREEN}✓ Tests passed${NC}"
else
    echo -e "${RED}✗ Tests failed${NC}"
    FAILED+=("test")
fi
echo ""

# Build
echo -e "${YELLOW}[5/5] Building MCP server...${NC}"
if bun run build:mcp; then
    echo -e "${GREEN}✓ Build passed${NC}"
else
    echo -e "${RED}✗ Build failed${NC}"
    FAILED+=("build")
fi
echo ""

# Summary
echo -e "${YELLOW}=== CI Summary ===${NC}"
if [ ${#FAILED[@]} -eq 0 ]; then
    echo -e "${GREEN}All checks passed! Ready to push.${NC}"
    exit 0
else
    echo -e "${RED}Failed checks: ${FAILED[*]}${NC}"
    exit 1
fi
