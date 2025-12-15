/**
 * MCP Server - Protocol handler with all tools registered
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { VaultManager } from '../vault/index.js'
import {
    readFileFromVault,
    writeFileToVault,
    editFileInVault,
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
    server.tool(
        'read_file',
        'Read a file from the vault with optional line range. Returns content with line numbers.',
        {
            file_path: z.string().describe("Path relative to vault root, e.g., 'notes/project.md'"),
            offset: z.number().optional().describe('Starting line number (1-indexed, default: 1)'),
            limit: z.number().optional().describe('Maximum number of lines to return (default: 2000)'),
        },
        async ({ file_path, offset, limit }) => {
            try {
                const result = await readFileFromVault(vaultManager.path, {
                    file_path,
                    offset,
                    limit,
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
    server.tool(
        'write_file',
        'Create a new file or completely overwrite an existing file in the vault. Changes are committed and pushed to GitHub.',
        {
            file_path: z.string().describe('Path relative to vault root'),
            content: z.string().describe('Complete file content to write'),
        },
        async ({ file_path, content }) => {
            try {
                const result = await writeFileToVault(vaultManager, {
                    file_path,
                    content,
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
    server.tool(
        'edit_file',
        'Perform surgical string replacement within a file. The old_string must be unique unless replace_all is true. Changes are committed and pushed to GitHub.',
        {
            file_path: z.string().describe('Path relative to vault root'),
            old_string: z.string().describe('Exact text to find and replace'),
            new_string: z.string().describe('Text to replace with'),
            replace_all: z
                .boolean()
                .optional()
                .describe('Replace all occurrences (default: false, requires unique match)'),
        },
        async ({ file_path, old_string, new_string, replace_all }) => {
            try {
                const result = await editFileInVault(vaultManager, {
                    file_path,
                    old_string,
                    new_string,
                    replace_all,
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

    // list_directory tool
    server.tool(
        'list_directory',
        'List files and folders in a directory. Returns names, types, paths, and metadata.',
        {
            path: z.string().optional().describe('Directory path relative to vault root (default: vault root)'),
            recursive: z.boolean().optional().describe('Include subdirectories recursively (default: false)'),
        },
        async ({ path, recursive }) => {
            try {
                const result = await listDirectoryInVault(vaultManager.path, {
                    path,
                    recursive,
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
    server.tool(
        'glob',
        'Find files matching a glob pattern. Results are sorted by modification time (most recent first).',
        {
            pattern: z.string().describe("Glob pattern, e.g., '**/*.md' for all markdown files"),
            path: z.string().optional().describe('Base directory to search from (default: vault root)'),
        },
        async ({ pattern, path }) => {
            try {
                const result = await globInVault(vaultManager.path, {
                    pattern,
                    path,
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
    server.tool(
        'grep',
        'Search file contents using regular expressions. Returns matching lines with file paths and line numbers.',
        {
            pattern: z.string().describe('Regular expression pattern to search for'),
            path: z.string().optional().describe('Directory to search in (default: vault root)'),
            include: z.string().optional().describe("Glob pattern to filter files, e.g., '*.md' (default: all files)"),
            ignore_case: z.boolean().optional().describe('Case insensitive search (default: false)'),
            context_lines: z
                .number()
                .optional()
                .describe('Number of lines to show before and after match (default: 0)'),
        },
        async ({ pattern, path, include, ignore_case, context_lines }) => {
            try {
                const result = await grepInVault(vaultManager.path, {
                    pattern,
                    path,
                    include,
                    ignore_case,
                    context_lines,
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
