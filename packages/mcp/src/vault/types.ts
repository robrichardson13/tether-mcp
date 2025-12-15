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
