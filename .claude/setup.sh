#!/bin/bash
# Tether MCP - Session Start Setup Script
# Installs dependencies for Claude Code web sessions

# Only run in remote (web) environments
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

set -e

echo "=== Tether MCP Environment Setup ==="

cd "$CLAUDE_PROJECT_DIR"

echo "Installing dependencies..."
bun install

echo "=== Setup Complete ==="

exit 0
