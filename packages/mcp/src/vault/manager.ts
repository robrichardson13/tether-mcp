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
 * Sleep for specified milliseconds
 */
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
}

// Retry configuration
const MAX_RETRY_ATTEMPTS = 3
const INITIAL_BACKOFF_MS = 1000 // 1 second
const MAX_BACKOFF_MS = 8000 // 8 seconds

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
    private pullMutex = new Mutex()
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
     * Recover from interrupted rebase state
     * @returns true if recovery was needed and succeeded, false if no recovery needed
     */
    private async recoverFromInterruptedRebase(): Promise<boolean> {
        const inRebase = await git.isRebaseInProgress(this.config.localPath)
        if (!inRebase) {
            return false
        }

        console.warn('[vault] Interrupted rebase detected, aborting...')
        const abortResult = await git.rebaseAbort(this.config.localPath)

        if (abortResult.success) {
            console.log('[vault] Successfully aborted interrupted rebase')
            return true
        }

        // Fallback: try hard reset if abort fails
        console.warn(`[vault] Rebase abort failed: ${abortResult.error}, attempting hard reset...`)
        const resetResult = await git.resetHard(this.config.localPath)

        if (resetResult.success) {
            console.log('[vault] Successfully recovered via hard reset')
            return true
        }

        console.error(`[vault] Recovery failed: ${resetResult.error}`)
        return false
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

            // Configure git user once (avoids spawning 2 processes per commit)
            await git.configureUser(this.config.localPath)

            // Check for and recover from interrupted rebase (must be done before pull)
            await this.recoverFromInterruptedRebase()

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

            // Configure git user once after clone (avoids spawning 2 processes per commit)
            await git.configureUser(this.config.localPath)

            this.lastPullTime = Date.now() // Fresh clone = fresh data
        }

        this.initialized = true
        console.log(`[vault] Vault initialized at ${this.config.localPath}`)
    }

    /**
     * Check if an error is transient and worth retrying
     */
    private isTransientError(error: string | undefined): boolean {
        if (!error) return false
        const transientPatterns = [
            'Resource temporarily unavailable',
            'cannot fork',
            'Connection refused',
            'Connection reset',
            'timed out',
            'timeout',
            'temporary failure',
            'Could not resolve host',
        ]
        return transientPatterns.some(pattern => error.toLowerCase().includes(pattern.toLowerCase()))
    }

    /**
     * Pull latest changes from remote with exponential backoff
     * @returns true if pull succeeded, false otherwise
     */
    async pull(): Promise<{ success: boolean; error?: string }> {
        // Serialize pulls to prevent concurrent git operations
        await this.pullMutex.acquire()

        try {
            // Check for and recover from any interrupted rebase before pulling
            await this.recoverFromInterruptedRebase()

            let lastError: string | undefined
            let backoffMs = INITIAL_BACKOFF_MS

            for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
                const result = await git.pull(this.config.localPath, { rebase: true })

                if (result.success) {
                    if (attempt > 1) {
                        console.log(`[vault] Pull succeeded on attempt ${attempt}`)
                    }
                    return { success: true }
                }

                lastError = result.error

                // Check if this is a rebase-related error that we can recover from
                const isRebaseError =
                    result.error?.includes('Cannot rebase onto multiple branches') ||
                    result.error?.includes('cannot pull with rebase')

                if (isRebaseError) {
                    console.warn(`[vault] Pull with rebase failed, attempting recovery: ${result.error}`)

                    // Try aborting any rebase state and resetting
                    await git.rebaseAbort(this.config.localPath)
                    await git.resetHard(this.config.localPath)

                    // Continue to next attempt (which will retry the pull)
                    continue
                }

                // For transient errors, apply exponential backoff before retry
                if (this.isTransientError(result.error) && attempt < MAX_RETRY_ATTEMPTS) {
                    console.warn(
                        `[vault] Pull failed (attempt ${attempt}/${MAX_RETRY_ATTEMPTS}): ${result.error}. ` +
                            `Retrying in ${backoffMs}ms...`,
                    )
                    await sleep(backoffMs)
                    backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS)
                    continue
                }

                // Non-transient error or final attempt, don't retry
                break
            }

            console.warn(`[vault] Pull failed after ${MAX_RETRY_ATTEMPTS} attempts: ${lastError}`)
            return { success: false, error: lastError }
        } finally {
            this.pullMutex.release()
        }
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
     * Commit and push a file move operation
     * Stages both source (deletion) and destination (addition) in a single commit
     * Uses mutex to prevent concurrent write interleaving
     */
    async commitMoveAndPush(sourcePath: string, destPath: string, message: string): Promise<CommitResult> {
        // Acquire mutex to prevent concurrent writes from interleaving
        await this.writeMutex.acquire()

        try {
            // Stage the source file (deletion)
            const addSourceResult = await git.add(this.config.localPath, sourcePath)
            if (!addSourceResult.success) {
                return {
                    success: false,
                    sha: '',
                    error: `Failed to stage source file deletion: ${addSourceResult.error}`,
                }
            }

            // Stage the destination file (addition)
            const addDestResult = await git.add(this.config.localPath, destPath)
            if (!addDestResult.success) {
                return {
                    success: false,
                    sha: '',
                    error: `Failed to stage destination file: ${addDestResult.error}`,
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
     * Commit and push multiple file changes in a single commit
     * Stages all provided paths (additions or deletions) and commits them together
     * Uses mutex to prevent concurrent write interleaving
     */
    async commitMultipleAndPush(paths: string[], message: string): Promise<CommitResult> {
        // Acquire mutex to prevent concurrent writes from interleaving
        await this.writeMutex.acquire()

        try {
            // Stage all files
            for (const filePath of paths) {
                const addResult = await git.add(this.config.localPath, filePath)
                if (!addResult.success) {
                    return {
                        success: false,
                        sha: '',
                        error: `Failed to stage file: ${addResult.error}`,
                    }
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
     * Commit and push a directory move operation
     * Stages all source files (deletions) and destination files (additions) in a single commit
     * Uses mutex to prevent concurrent write interleaving
     */
    async commitDirectoryMoveAndPush(
        sourcePaths: string[],
        destPaths: string[],
        message: string,
    ): Promise<CommitResult> {
        // Acquire mutex to prevent concurrent writes from interleaving
        await this.writeMutex.acquire()

        try {
            // Stage all source files (deletions)
            for (const sourcePath of sourcePaths) {
                const addResult = await git.add(this.config.localPath, sourcePath)
                if (!addResult.success) {
                    return {
                        success: false,
                        sha: '',
                        error: `Failed to stage source file deletion: ${addResult.error}`,
                    }
                }
            }

            // Stage all destination files (additions)
            for (const destPath of destPaths) {
                const addResult = await git.add(this.config.localPath, destPath)
                if (!addResult.success) {
                    return {
                        success: false,
                        sha: '',
                        error: `Failed to stage destination file: ${addResult.error}`,
                    }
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
