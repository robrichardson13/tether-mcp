/**
 * MCP Server - Protocol handler with all tools registered
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod/v4'
import type { VaultManager } from '../vault/index.js'
import {
    readFileFromVault,
    writeFileToVault,
    editFileInVault,
    deleteFileFromVault,
    listDirectoryInVault,
    globInVault,
    grepInVault,
} from './tools/index.js'

export function createMcpServer(vaultManager: VaultManager): McpServer {
    const server = new McpServer({
        name: 'tether',
        version: '0.1.0',
    })

    // read_file tool
    server.registerTool(
        'read_file',
        {
            description: 'Read a file from the vault with optional line range. Returns content with line numbers.',
            inputSchema: {
                file_path: z.string().describe("Path relative to vault root, e.g., 'notes/project.md'"),
                offset: z.number().optional().describe('Starting line number (1-indexed, default: 1)'),
                limit: z.number().optional().describe('Maximum number of lines to return (default: 2000)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Read File',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: { file_path: string; offset?: number; limit?: number }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await readFileFromVault(vaultManager.path, {
                    file_path: args.file_path,
                    offset: args.offset,
                    limit: args.limit,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: result.content,
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // write_file tool
    server.registerTool(
        'write_file',
        {
            description:
                'Create a new file or completely overwrite an existing file in the vault. Changes are committed and pushed to GitHub.',
            inputSchema: {
                file_path: z.string().describe('Path relative to vault root'),
                content: z.string().describe('Complete file content to write'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Write File',
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async (args: { file_path: string; content: string }) => {
            try {
                const result = await writeFileToVault(vaultManager, {
                    file_path: args.file_path,
                    content: args.content,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `File written successfully. Commit SHA: ${result.sha}`,
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // edit_file tool
    server.registerTool(
        'edit_file',
        {
            description:
                'Perform surgical string replacement within a file. The old_string must be unique unless replace_all is true. Changes are committed and pushed to GitHub.',
            inputSchema: {
                file_path: z.string().describe('Path relative to vault root'),
                old_string: z.string().describe('Exact text to find and replace'),
                new_string: z.string().describe('Text to replace with'),
                replace_all: z
                    .boolean()
                    .optional()
                    .describe('Replace all occurrences (default: false, requires unique match)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Edit File',
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: true,
            },
        },
        async (args: { file_path: string; old_string: string; new_string: string; replace_all?: boolean }) => {
            try {
                const result = await editFileInVault(vaultManager, {
                    file_path: args.file_path,
                    old_string: args.old_string,
                    new_string: args.new_string,
                    replace_all: args.replace_all,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `Made ${result.replacements} replacement(s). Commit SHA: ${result.sha}`,
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // delete_file tool
    server.registerTool(
        'delete_file',
        {
            description: 'Delete a file from the vault. Changes are committed and pushed to GitHub.',
            inputSchema: {
                file_path: z.string().describe('Path relative to vault root'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Delete File',
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async (args: { file_path: string }) => {
            try {
                const result = await deleteFileFromVault(vaultManager, {
                    file_path: args.file_path,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `File deleted successfully. Commit SHA: ${result.sha}`,
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // list_directory tool
    server.registerTool(
        'list_directory',
        {
            description: 'List files and folders in a directory. Returns names, types, paths, and metadata.',
            inputSchema: {
                path: z.string().optional().describe('Directory path relative to vault root (default: vault root)'),
                recursive: z.boolean().optional().describe('Include subdirectories recursively (default: false)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'List Directory',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: { path?: string; recursive?: boolean }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await listDirectoryInVault(vaultManager.path, {
                    path: args.path,
                    recursive: args.recursive,
                })

                const formatted = result.entries
                    .map(entry => {
                        const icon = entry.type === 'directory' ? '📁' : '📄'
                        const size = entry.size !== undefined ? ` (${entry.size} bytes)` : ''
                        return `${icon} ${entry.path}${size}`
                    })
                    .join('\n')

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: formatted || '(empty directory)',
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // glob tool
    server.registerTool(
        'glob',
        {
            description:
                'Find files matching a glob pattern. Results are sorted by modification time (most recent first).',
            inputSchema: {
                pattern: z.string().describe("Glob pattern, e.g., '**/*.md' for all markdown files"),
                path: z.string().optional().describe('Base directory to search from (default: vault root)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Glob',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: { pattern: string; path?: string }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await globInVault(vaultManager.path, {
                    pattern: args.pattern,
                    path: args.path,
                })

                const formatted = result.files
                    .map(file => `${file.path} (${file.size} bytes, ${file.modified_at})`)
                    .join('\n')

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: formatted || '(no matches)',
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    // grep tool
    server.registerTool(
        'grep',
        {
            description:
                'Search file contents using regular expressions. Returns matching lines with file paths and line numbers.',
            inputSchema: {
                pattern: z.string().describe('Regular expression pattern to search for'),
                path: z.string().optional().describe('Directory to search in (default: vault root)'),
                include: z
                    .string()
                    .optional()
                    .describe("Glob pattern to filter files, e.g., '*.md' (default: all files)"),
                ignore_case: z.boolean().optional().describe('Case insensitive search (default: false)'),
                context_lines: z
                    .number()
                    .optional()
                    .describe('Number of lines to show before and after match (default: 0)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Grep',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: {
            pattern: string
            path?: string
            include?: string
            ignore_case?: boolean
            context_lines?: number
        }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await grepInVault(vaultManager.path, {
                    pattern: args.pattern,
                    path: args.path,
                    include: args.include,
                    ignore_case: args.ignore_case,
                    context_lines: args.context_lines,
                })

                const formatted = result.matches
                    .map(match => `${match.file}:${match.line_number}: ${match.content}`)
                    .join('\n\n')

                const truncatedNote = result.truncated ? '\n\n(results truncated, refine your search)' : ''

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: (formatted || '(no matches)') + truncatedNote,
                        },
                    ],
                }
            } catch (error) {
                return {
                    isError: true,
                    content: [
                        {
                            type: 'text' as const,
                            text: (error as Error).message,
                        },
                    ],
                }
            }
        },
    )

    return server
}
