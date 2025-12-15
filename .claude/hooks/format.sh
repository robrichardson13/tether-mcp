#!/bin/bash
# Hook script to auto-format files with prettier after Write/Edit

input=$(cat)
file_path=$(echo "$input" | jq -r '.tool_input.file_path')

if [ -n "$file_path" ] && [ "$file_path" != "null" ]; then
  bunx prettier -w "$file_path" 2>/dev/null || true
fi
