/**
 * Export all tool definitions
 */

export type { ToolDefinition, ToolConfig, ToolResult } from './types.js'

export { readFileTool } from './read-file.js'
export { writeFileTool } from './write-file.js'
export { editFileTool } from './edit-file.js'
export { deleteFileTool } from './delete-file.js'
export { listDirectoryTool } from './list-directory.js'
export { globTool } from './glob.js'
export { grepTool } from './grep.js'
export { moveFileTool } from './move-file.js'
export { copyFileTool } from './copy-file.js'
export { createDirectoryTool } from './create-directory.js'

import { readFileTool } from './read-file.js'
import { writeFileTool } from './write-file.js'
import { editFileTool } from './edit-file.js'
import { deleteFileTool } from './delete-file.js'
import { listDirectoryTool } from './list-directory.js'
import { globTool } from './glob.js'
import { grepTool } from './grep.js'
import { moveFileTool } from './move-file.js'
import { copyFileTool } from './copy-file.js'
import { createDirectoryTool } from './create-directory.js'
import type { ToolDefinition } from './types.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const allTools: ToolDefinition<any>[] = [
    readFileTool,
    writeFileTool,
    editFileTool,
    deleteFileTool,
    listDirectoryTool,
    globTool,
    grepTool,
    moveFileTool,
    copyFileTool,
    createDirectoryTool,
]
