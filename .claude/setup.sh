#!/bin/bash
# Tether MCP - Session Start Setup Script
# This script runs when a new Claude Code session starts
set -e

echo "=== Tether MCP Environment Setup ==="

# Navigate to project root
cd "$CLAUDE_PROJECT_DIR"

# Install dependencies
echo "Installing dependencies..."
bun install

# Run tests to verify setup
echo "Running tests to verify setup..."
cd packages/mcp
bun test

echo "=== Setup Complete ==="
echo ""
echo "Available commands:"
echo "  bun test           - Run all tests"
echo "  bun test --watch   - Run tests in watch mode"
echo "  bun run dev        - Start development server"
echo "  bun run build      - Build for production"

exit 0
