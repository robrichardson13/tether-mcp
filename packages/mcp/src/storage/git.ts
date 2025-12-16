/**
 * Git Storage Provider - implements StorageProvider using Git/GitHub
 *
 * This is the default storage provider that persists changes via Git commits
 * and syncs with a remote GitHub repository.
 */

import { VaultManager, createVaultManagerFromEnv } from '../vault/index.js'
import type { StorageProvider, StorageResult } from './types.js'

/**
 * Git-based storage provider
 * Wraps VaultManager to implement the StorageProvider interface
 */
export class GitStorageProvider implements StorageProvider {
    private vaultManager: VaultManager

    constructor(vaultManager: VaultManager) {
        this.vaultManager = vaultManager
    }

    get path(): string {
        return this.vaultManager.path
    }

    async initialize(): Promise<void> {
        await this.vaultManager.initialize()
    }

    async persist(filePath: string, operation: string): Promise<StorageResult> {
        const result = await this.vaultManager.commitAndPush(filePath, operation)
        return {
            success: result.success,
            error: result.error,
        }
    }

    async syncIfStale(): Promise<void> {
        await this.vaultManager.pullIfStale()
    }

    async sync(): Promise<StorageResult> {
        const result = await this.vaultManager.pull()
        return {
            success: result.success,
            error: result.error,
        }
    }

    async onSessionConnect(): Promise<void> {
        await this.vaultManager.onSessionConnect()
    }
}

/**
 * Create a GitStorageProvider from environment variables
 */
export function createGitStorageProviderFromEnv(): GitStorageProvider {
    const vaultManager = createVaultManagerFromEnv()
    return new GitStorageProvider(vaultManager)
}
