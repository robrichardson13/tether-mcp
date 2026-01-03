/**
 * Vault types for git-backed file storage
 */

export interface VaultConfig {
    /** GitHub repository URL */
    repoUrl: string
    /** GitHub Personal Access Token */
    pat: string
    /** Local path where vault is cloned */
    localPath: string
}

export interface GitResult {
    success: boolean
    output: string
    error?: string
}

export interface CommitResult {
    success: boolean
    sha: string
    error?: string
}

/**
 * Configuration for multi-repo setup
 */
export interface MultiVaultConfig {
    /** Comma-separated repository URLs */
    repoUrls: string[]
    /** GitHub Personal Access Token (shared for all repos) */
    pat: string
    /** Base path where repos are cloned (each repo gets a subdirectory) */
    basePath: string
}

/**
 * Parse repository name from a GitHub URL
 * @example
 * parseRepoName('https://github.com/user/notes.git') // 'notes'
 * parseRepoName('https://github.com/user/my-docs') // 'my-docs'
 */
export function parseRepoName(url: string): string {
    // Remove trailing slash if present
    const trimmed = url.replace(/\/$/, '')
    // Remove .git suffix if present
    const withoutGit = trimmed.replace(/\.git$/, '')

    // Try to parse as URL
    try {
        const parsed = new URL(withoutGit)
        // Get the pathname and extract last segment
        const pathSegments = parsed.pathname.split('/').filter(s => s.length > 0)
        if (pathSegments.length < 2) {
            // Need at least owner/repo
            throw new Error(`Cannot parse repository name from URL: ${url}`)
        }
        const repoName = pathSegments[pathSegments.length - 1]
        return repoName
    } catch (error) {
        // If it's a URL parse error (not our error), throw
        if (error instanceof Error && error.message.includes('Cannot parse repository name')) {
            throw error
        }
        // For URL parsing failures, fall back to simple path extraction
        const segments = withoutGit.split('/')
        const repoName = segments[segments.length - 1]

        if (!repoName || repoName.length === 0) {
            throw new Error(`Cannot parse repository name from URL: ${url}`)
        }

        return repoName
    }
}
