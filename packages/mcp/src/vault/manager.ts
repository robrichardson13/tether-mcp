/**
 * Vault Manager - handles git operations for the vault
 */

import { existsSync } from 'node:fs'
import * as git from './git.js'
import type { VaultConfig, CommitResult } from './types.js'

export class VaultManager {
    private config: VaultConfig
    private initialized = false

    constructor(config: VaultConfig) {
        this.config = config
    }

    /**
     * Get the vault's local path
     */
    get path(): string {
        return this.config.localPath
    }

    /**
     * Initialize the vault - clone if needed, pull if exists
     */
    async initialize(): Promise<void> {
        if (this.initialized) {
            return
        }

        const vaultExists = existsSync(this.config.localPath)
        const isGitRepo = vaultExists && (await git.isRepo(this.config.localPath))

        if (isGitRepo) {
            console.log(`[vault] Vault exists at ${this.config.localPath}, pulling latest...`)
            const result = await git.pull(this.config.localPath)
            if (!result.success) {
                console.warn(`[vault] Pull failed: ${result.error}`)
                // Continue anyway - we can work with stale data
            }
        } else {
            console.log(`[vault] Cloning vault to ${this.config.localPath}...`)
            const result = await git.clone(this.config.repoUrl, this.config.localPath, this.config.pat)
            if (!result.success) {
                throw new Error(`Failed to clone vault: ${result.error}`)
            }
        }

        this.initialized = true
        console.log(`[vault] Vault initialized at ${this.config.localPath}`)
    }

    /**
     * Pull latest changes from remote
     */
    async pull(): Promise<void> {
        const result = await git.pull(this.config.localPath, { rebase: true })
        if (!result.success) {
            console.warn(`[vault] Pull failed: ${result.error}`)
        }
    }

    /**
     * Commit and push a file change
     */
    async commitAndPush(filePath: string, message: string): Promise<CommitResult> {
        // Pull first to catch any external changes
        await this.pull()

        // Stage the file
        const addResult = await git.add(this.config.localPath, filePath)
        if (!addResult.success) {
            return {
                success: false,
                sha: '',
                error: `Failed to stage file: ${addResult.error}`,
            }
        }

        // Commit
        const commitResult = await git.commit(this.config.localPath, message)
        if (!commitResult.success) {
            return commitResult
        }

        // Push
        const pushResult = await git.push(this.config.localPath)
        if (!pushResult.success) {
            return {
                success: false,
                sha: commitResult.sha,
                error: `Committed but failed to push: ${pushResult.error}`,
            }
        }

        return commitResult
    }

    /**
     * Sync on session connect - pull latest changes
     */
    async onSessionConnect(): Promise<void> {
        console.log('[vault] Session connected, pulling latest changes...')
        await this.pull()
    }
}

/**
 * Create a VaultManager from environment variables
 */
export function createVaultManagerFromEnv(): VaultManager {
    const repoUrl = process.env.GITHUB_REPO_URL
    const pat = process.env.GITHUB_PAT
    const localPath = process.env.VAULT_PATH || '/data/vault'

    if (!repoUrl) {
        throw new Error('GITHUB_REPO_URL environment variable is required')
    }
    if (!pat) {
        throw new Error('GITHUB_PAT environment variable is required')
    }

    return new VaultManager({
        repoUrl,
        pat,
        localPath,
    })
}
