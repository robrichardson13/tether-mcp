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
    moveFileInVault,
    createDirectoryInVault,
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
            description:
                'Read a file from the vault with optional line range. Returns content with line numbers and metadata about truncation.',
            inputSchema: {
                file_path: z.string().describe("Path relative to vault root, e.g., 'notes/project.md'"),
                offset: z.number().optional().describe('Starting line number (1-indexed, default: 1)'),
                limit: z.number().optional().describe('Maximum number of lines to return (default: 2000)'),
                max_chars: z
                    .number()
                    .optional()
                    .describe('Maximum characters in response (default: 100000, ~25k tokens)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Read File',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: { file_path: string; offset?: number; limit?: number; max_chars?: number }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await readFileFromVault(vaultManager.path, {
                    file_path: args.file_path,
                    offset: args.offset,
                    limit: args.limit,
                    max_chars: args.max_chars,
                })

                // Build response with metadata
                const metadataLine = `[${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens, ${result.total_lines} total lines]`
                const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: result.content + truncatedNote + `\n\n${metadataLine}`,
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
                'Create a new file or completely overwrite an existing file in the vault. Changes are persisted and synchronized.',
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
                await writeFileToVault(vaultManager, {
                    file_path: args.file_path,
                    content: args.content,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: 'File written successfully.',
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
                'Perform surgical string replacement within a file. The old_string must be unique unless replace_all is true. Changes are persisted and synchronized.',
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
                            text: `Made ${result.replacements} replacement(s).`,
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
            description: 'Delete a file from the vault. Changes are persisted and synchronized.',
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
                await deleteFileFromVault(vaultManager, {
                    file_path: args.file_path,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: 'File deleted successfully.',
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
                        const typeIndicator = entry.type === 'directory' ? '[dir]' : '[file]'
                        const size = entry.size !== undefined ? ` (${entry.size} bytes)` : ''
                        return `${typeIndicator} ${entry.path}${size}`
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
                'Find files matching a glob pattern. Results are sorted by modification time (most recent first). Limited to prevent context overflow.',
            inputSchema: {
                pattern: z.string().describe("Glob pattern, e.g., '**/*.md' for all markdown files"),
                path: z.string().optional().describe('Base directory to search from (default: vault root)'),
                limit: z.number().optional().describe('Maximum files to return (default: 100)'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Glob',
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
            },
        },
        async (args: { pattern: string; path?: string; limit?: number }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await globInVault(vaultManager.path, {
                    pattern: args.pattern,
                    path: args.path,
                    limit: args.limit,
                })

                const formatted = result.files
                    .map(file => `${file.path} (${file.size} bytes, ${file.modified_at})`)
                    .join('\n')

                // Build response with metadata
                const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
                const metadataLine = `[${result.files.length} files, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens]`

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: (formatted || '(no matches)') + truncatedNote + `\n\n${metadataLine}`,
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
                'Search file contents using regular expressions. Default output shows only file paths (files_with_matches mode). Use output_mode: "content" to show matching lines. Results are limited to prevent context overflow.',
            inputSchema: {
                pattern: z.string().describe('Regular expression pattern to search for'),
                path: z.string().optional().describe('File or directory to search in (default: vault root)'),
                output_mode: z
                    .enum(['content', 'files_with_matches', 'count'])
                    .optional()
                    .describe(
                        'Output mode: "content" shows matching lines, "files_with_matches" shows file paths (default), "count" shows match counts',
                    ),
                glob: z
                    .string()
                    .optional()
                    .describe(
                        'Glob pattern to filter files (e.g., "*.js", "*.{ts,tsx}") - use **/ prefix for recursive',
                    ),
                type: z
                    .string()
                    .optional()
                    .describe('File type to search (js, ts, py, rust, go, java, md, etc.) - more efficient than glob'),
                case_insensitive: z.boolean().optional().describe('Case insensitive search (-i flag, default: false)'),
                show_line_numbers: z
                    .boolean()
                    .optional()
                    .describe('Show line numbers in output (-n flag, requires output_mode: "content", default: true)'),
                context_after: z
                    .number()
                    .optional()
                    .describe('Number of lines to show after each match (-A flag, requires output_mode: "content")'),
                context_before: z
                    .number()
                    .optional()
                    .describe('Number of lines to show before each match (-B flag, requires output_mode: "content")'),
                context: z
                    .number()
                    .optional()
                    .describe(
                        'Number of lines to show before AND after each match (-C flag, requires output_mode: "content")',
                    ),
                multiline: z
                    .boolean()
                    .optional()
                    .describe('Enable multiline mode where patterns can span lines (default: false)'),
                head_limit: z.number().optional().describe('Limit output to first N lines/entries (default: 100)'),
                max_chars: z
                    .number()
                    .optional()
                    .describe('Maximum characters in response (default: 30000, ~7.5k tokens)'),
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
            output_mode?: 'content' | 'files_with_matches' | 'count'
            glob?: string
            type?: string
            case_insensitive?: boolean
            show_line_numbers?: boolean
            context_after?: number
            context_before?: number
            context?: number
            multiline?: boolean
            head_limit?: number
            max_chars?: number
        }) => {
            try {
                // Sync with remote if stale before reading
                await vaultManager.pullIfStale()

                const result = await grepInVault(vaultManager.path, {
                    pattern: args.pattern,
                    path: args.path,
                    output_mode: args.output_mode,
                    glob: args.glob,
                    type: args.type,
                    case_insensitive: args.case_insensitive,
                    show_line_numbers: args.show_line_numbers,
                    context_after: args.context_after,
                    context_before: args.context_before,
                    context: args.context,
                    multiline: args.multiline,
                    head_limit: args.head_limit,
                    max_chars: args.max_chars,
                })

                let formatted: string
                const showLineNumbers = args.show_line_numbers !== false // Default true

                if (result.output_mode === 'files_with_matches') {
                    // Just file paths
                    const matches = result.matches as { file: string }[]
                    formatted = matches.map(m => m.file).join('\n')
                } else if (result.output_mode === 'count') {
                    // File paths with counts
                    const matches = result.matches as { file: string; count: number }[]
                    formatted = matches.map(m => `${m.file}:${m.count}`).join('\n')
                } else {
                    // Content mode - ripgrep style formatting
                    const matches = result.matches as {
                        file: string
                        line_number: number
                        content: string
                        is_context?: boolean
                    }[]

                    // Group by file to add separators between files
                    let lastFile = ''
                    const lines: string[] = []

                    for (const match of matches) {
                        // Add separator between different files if there's context
                        if (lastFile && lastFile !== match.file && lines.length > 0) {
                            lines.push('--')
                        }
                        lastFile = match.file

                        // Format: file:line:content for matches, file-line-content for context
                        const separator = match.is_context ? '-' : ':'
                        if (showLineNumbers) {
                            lines.push(`${match.file}${separator}${match.line_number}${separator}${match.content}`)
                        } else {
                            lines.push(`${match.file}${separator}${match.content}`)
                        }
                    }

                    formatted = lines.join('\n')
                }

                // Build response with metadata
                const truncatedNote = result.metadata.suggestion ? `\n\n${result.metadata.suggestion}` : ''
                const metadataLine = `[${result.matches.length} results, ${result.metadata.chars} chars, ~${result.metadata.estimated_tokens} tokens${result.total_matches ? `, ${result.total_matches} total matches` : ''}]`

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: (formatted || '(no matches)') + truncatedNote + `\n\n${metadataLine}`,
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

    // move_file tool
    server.registerTool(
        'move_file',
        {
            description:
                'Move or rename a file within the vault. Fails if destination exists or destination directory does not exist.',
            inputSchema: {
                source_path: z.string().describe('Current path relative to vault root'),
                destination_path: z.string().describe('New path relative to vault root'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Move File',
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: true,
            },
        },
        async (args: { source_path: string; destination_path: string }) => {
            try {
                const result = await moveFileInVault(vaultManager, {
                    source_path: args.source_path,
                    destination_path: args.destination_path,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `File moved from ${result.source_path} to ${result.destination_path}`,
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

    // create_directory tool
    server.registerTool(
        'create_directory',
        {
            description:
                'Create a new directory in the vault. Creates parent directories if needed (like mkdir -p). Succeeds silently if directory already exists.',
            inputSchema: {
                path: z.string().describe('Directory path relative to vault root'),
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any,
            annotations: {
                title: 'Create Directory',
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async (args: { path: string }) => {
            try {
                const result = await createDirectoryInVault(vaultManager, {
                    path: args.path,
                })

                return {
                    content: [
                        {
                            type: 'text' as const,
                            text: `Directory created: ${result.path}`,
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
