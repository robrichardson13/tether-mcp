Run all CI checks locally before pushing a PR. Execute these commands in order and report any failures:

1. **Type Check**: `bun run typecheck`
2. **Lint**: `bun run lint`
3. **Format Check**: `bun run format:check`
4. **Tests**: `bun run test`
5. **Build**: `bun run build:mcp`

For each step:
- Run the command
- Report whether it passed or failed
- If it fails, show the error output
- Continue to the next check even if one fails

At the end, provide a summary of all results indicating which checks passed and which failed. If format check fails, remind the user they can run `bun run format` to auto-fix formatting issues.
