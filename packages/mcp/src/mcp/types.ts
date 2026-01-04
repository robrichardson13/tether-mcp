/**
 * MCP tool types
 */

// Common metadata returned by read-oriented tools
export interface ResponseMetadata {
    chars: number // Total characters in response content
    estimated_tokens: number // Estimated tokens (chars / 4)
    truncated: boolean // Whether output was truncated
    total_available?: number // Total chars/lines/items available before truncation
    suggestion?: string // Suggestion for user if truncated
}

// Read file types
export interface ReadFileInput {
    file_path: string
    offset?: number // Starting line (1-indexed, default: 1)
    limit?: number // Max lines to return (default: 2000)
    max_chars?: number // Max characters in response (default: 100000)
}

export interface ReadFileOutput {
    content: string
    total_lines: number
    truncated: boolean
    metadata: ResponseMetadata
}

// Write file types
export interface WriteFileInput {
    file_path: string
    content: string
}

export interface WriteFileOutput {
    success: boolean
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
    limit?: number // Max files to return (default: 100)
}

export interface FileMatch {
    path: string
    modified_at: string
    size: number
}

export interface GlobOutput {
    files: FileMatch[]
    truncated: boolean
    metadata: ResponseMetadata
}

// Delete file types
export interface DeleteFileInput {
    file_path: string
}

export interface DeleteFileOutput {
    success: boolean
}

// Move file types
export interface MoveFileInput {
    source_path: string
    destination_path: string
}

export interface MoveFileOutput {
    success: boolean
    source_path: string
    destination_path: string
}

// Copy file types
export interface CopyFileInput {
    source_path: string
    destination_path: string
}

export interface CopyFileOutput {
    success: boolean
    source_path: string
    destination_path: string
}

// Create directory types
export interface CreateDirectoryInput {
    path: string
}

export interface CreateDirectoryOutput {
    success: boolean
    path: string
}

// Grep types
export type GrepOutputMode = 'content' | 'files_with_matches' | 'count'

export interface GrepInput {
    pattern: string
    path?: string
    glob?: string // Glob pattern to filter files (e.g., "*.js", "*.{ts,tsx}")
    type?: string // File type filter (js, py, rust, go, java, etc.)
    output_mode?: GrepOutputMode // Default: "files_with_matches"
    case_insensitive?: boolean // -i flag
    show_line_numbers?: boolean // -n flag, only with output_mode: "content"
    context_after?: number // -A flag, lines after match
    context_before?: number // -B flag, lines before match
    context?: number // -C flag, lines before AND after match
    multiline?: boolean // Enable multiline mode
    head_limit?: number // Limit output to first N lines/entries (default: 100)
    max_chars?: number // Max total characters in response (default: 30000)
}

// Match for content output mode
export interface GrepContentMatch {
    file: string
    line_number: number
    content: string
    is_context?: boolean // true if this is a context line, false/undefined if match
}

// Result for files_with_matches mode
export interface GrepFileMatch {
    file: string
}

// Result for count mode
export interface GrepCountMatch {
    file: string
    count: number
}

export interface GrepOutput {
    // For content mode: array of content matches
    // For files_with_matches mode: array of file matches
    // For count mode: array of count matches
    matches: GrepContentMatch[] | GrepFileMatch[] | GrepCountMatch[]
    truncated: boolean
    output_mode: GrepOutputMode
    total_matches?: number // Total matches found before truncation
    metadata: ResponseMetadata
}
