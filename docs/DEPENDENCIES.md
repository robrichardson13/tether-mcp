# Dependency Notes

This document tracks known dependency compatibility issues and upgrade considerations.

## @hono/mcp + @modelcontextprotocol/sdk

**Status**: Pinned to exact version
**Current versions**: `@hono/mcp@0.2.2`, `@modelcontextprotocol/sdk@1.24.3`

### Issue (December 2024)

`@modelcontextprotocol/sdk@1.25.0` introduced breaking changes by removing exports that `@hono/mcp` depends on:
- `isJSONRPCError`
- `isJSONRPCResponse`

This caused build failures on Railway (clean Docker builds) while local builds succeeded due to cached `node_modules`.

### Resolution

Pinned `@modelcontextprotocol/sdk` to exact version `1.24.3` (no caret) in `packages/mcp/package.json`.

### When Upgrading

Before upgrading either package:

1. Check `@hono/mcp` release notes for SDK compatibility
2. Test the build in a clean environment (or delete `node_modules` locally)
3. Upgrade both packages together if needed
4. Run `bun run build:mcp` to verify the bundle compiles

### Related Links

- [@hono/mcp npm](https://www.npmjs.com/package/@hono/mcp)
- [@modelcontextprotocol/sdk npm](https://www.npmjs.com/package/@modelcontextprotocol/sdk)
