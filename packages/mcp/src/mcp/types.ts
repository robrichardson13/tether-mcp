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
    head_limit?: number // Limit output to first N lines/entries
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
}
