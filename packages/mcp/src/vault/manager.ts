/**
 * Vault Manager - handles git operations for the vault
 *
 * Implements the StorageProvider interface for Git-based storage.
 */

import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import * as git from './git.js'
import type { VaultConfig, CommitResult } from './types.js'
import type { StorageProvider, StorageResult } from '../storage/types.js'

/**
 * Simple mutex for serializing write operations
 */
class Mutex {
    private locked = false
    private queue: (() => void)[] = []

    async acquire(): Promise<void> {
        if (!this.locked) {
            this.locked = true
            return
        }

        return new Promise(resolve => {
            this.queue.push(resolve)
        })
    }

    release(): void {
        const next = this.queue.shift()
        if (next) {
            next()
        } else {
            this.locked = false
        }
    }
}

export class VaultManager implements StorageProvider {
    private config: VaultConfig
    private initialized = false
    private writeMutex = new Mutex()
    private lastPullTime: number = 0
    private readonly pullStaleThresholdMs: number = 30000 // 30 seconds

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
            // Set PAT for error sanitization (clone would have done this, but vault already exists)
            git.setPat(this.config.pat)

            // Check for dirty working tree (could be left from previous crash or bug)
            const statusResult = await git.status(this.config.localPath)
            if (statusResult.success && statusResult.output.trim()) {
                console.warn('[vault] Dirty working tree detected, resetting to HEAD...')
                const resetResult = await git.resetHard(this.config.localPath)
                if (!resetResult.success) {
                    console.error(`[vault] Reset failed: ${resetResult.error}`)
                    // Continue anyway - pull might still work
                }
            }

            console.log(`[vault] Vault exists at ${this.config.localPath}, pulling latest...`)
            const result = await git.pull(this.config.localPath)
            if (!result.success) {
                console.warn(`[vault] Pull failed: ${result.error}`)
                // Continue anyway - we can work with stale data on startup
            } else {
                this.lastPullTime = Date.now()
            }
        } else {
            // If directory exists but is not a valid git repo, clean it first
            if (vaultExists) {
                console.log(`[vault] Directory exists but is not a git repo, cleaning...`)
                await rm(this.config.localPath, { recursive: true, force: true })
            }

            console.log(`[vault] Cloning vault to ${this.config.localPath}...`)
            const result = await git.clone(this.config.repoUrl, this.config.localPath, this.config.pat)
            if (!result.success) {
                throw new Error(`Failed to clone vault: ${result.error}`)
            }
            this.lastPullTime = Date.now() // Fresh clone = fresh data
        }

        this.initialized = true
        console.log(`[vault] Vault initialized at ${this.config.localPath}`)
    }

    /**
     * Pull latest changes from remote
     * @returns true if pull succeeded, false otherwise
     */
    async pull(): Promise<{ success: boolean; error?: string }> {
        const result = await git.pull(this.config.localPath, { rebase: true })
        if (!result.success) {
            console.warn(`[vault] Pull failed: ${result.error}`)
            return { success: false, error: result.error }
        }
        return { success: true }
    }

    /**
     * Pull if the last pull was longer ago than the threshold.
     * Used before read operations to ensure fresh data without excessive pulls.
     */
    async pullIfStale(): Promise<void> {
        const now = Date.now()
        if (now - this.lastPullTime > this.pullStaleThresholdMs) {
            const result = await this.pull()
            if (result.success) {
                this.lastPullTime = now
            }
        }
    }

    // ============================================
    // StorageProvider interface methods
    // ============================================

    /**
     * Persist changes for a file (StorageProvider interface)
     * Commits and pushes the file to the remote repository.
     */
    async persist(filePath: string, operation: string): Promise<StorageResult> {
        const result = await this.commitAndPush(filePath, operation)
        return {
            success: result.success,
            error: result.error,
        }
    }

    /**
     * Sync with remote if stale (StorageProvider interface)
     * Alias for pullIfStale.
     */
    async syncIfStale(): Promise<void> {
        await this.pullIfStale()
    }

    /**
     * Full sync with remote (StorageProvider interface)
     * Pulls latest changes from the remote repository.
     */
    async sync(): Promise<StorageResult> {
        return await this.pull()
    }

    /**
     * Commit and push a file change
     * Uses mutex to prevent concurrent write interleaving
     */
    async commitAndPush(filePath: string, message: string): Promise<CommitResult> {
        // Acquire mutex to prevent concurrent writes from interleaving
        await this.writeMutex.acquire()

        try {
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
        } finally {
            // Always release mutex
            this.writeMutex.release()
        }
    }

    /**
     * Sync on session connect - pull latest changes
     */
    async onSessionConnect(): Promise<void> {
        console.log('[vault] Session connected, pulling latest changes...')
        const result = await this.pull()
        if (result.success) {
            this.lastPullTime = Date.now()
        }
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
