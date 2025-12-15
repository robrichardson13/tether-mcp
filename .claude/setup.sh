#!/bin/bash
# Tether MCP - Session Start Setup Script
# This script runs when a new Claude Code web session starts

# Only run in Claude Code web environment (not local)
if [[ "$HOME" != "/home/user" ]]; then
  exit 0
fi

set -e

echo "=== Tether MCP Environment Setup ==="

# Navigate to project root
cd "$CLAUDE_PROJECT_DIR"

# Install dependencies
echo "Installing dependencies..."
bun install

echo "=== Setup Complete ==="

exit 0
