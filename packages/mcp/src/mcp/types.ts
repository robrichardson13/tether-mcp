/**
 * MCP tool types
 */

// Read file types
export interface ReadFileInput {
    file_path: string
    offset?: number
    limit?: number
}

export interface ReadFileOutput {
    content: string
    total_lines: number
    truncated: boolean
}

// Write file types
export interface WriteFileInput {
    file_path: string
    content: string
}

export interface WriteFileOutput {
    success: boolean
    sha: string
}

// Edit file types
export interface EditFileInput {
    file_path: string
    old_string: string
    new_string: string
    replace_all?: boolean
}

export interface EditFileOutput {
    success: boolean
    replacements: number
    sha: string
}

// List directory types
export interface ListDirectoryInput {
    path?: string
    recursive?: boolean
}

export interface DirectoryEntry {
    name: string
    type: 'file' | 'directory'
    path: string
    modified_at: string
    size?: number
}

export interface ListDirectoryOutput {
    entries: DirectoryEntry[]
}

// Glob types
export interface GlobInput {
    pattern: string
    path?: string
}

export interface FileMatch {
    path: string
    modified_at: string
    size: number
}

export interface GlobOutput {
    files: FileMatch[]
}

// Delete file types
export interface DeleteFileInput {
    file_path: string
}

export interface DeleteFileOutput {
    success: boolean
    sha: string
}

// Grep types
export interface GrepInput {
    pattern: string
    path?: string
    include?: string
    ignore_case?: boolean
    context_lines?: number
}

export interface GrepMatch {
    file: string
    line_number: number
    content: string
}

export interface GrepOutput {
    matches: GrepMatch[]
    truncated: boolean
}
