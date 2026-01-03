/**
 * Factory function for creating storage providers
 *
 * Provides backward compatibility between single-repo and multi-repo configurations.
 */

import { createVaultManagerFromEnv } from './manager.js'
import { createMultiVaultManagerFromEnv } from './multi-manager.js'
import type { StorageProvider } from '../storage/types.js'

/**
 * Create a storage provider from environment variables
 *
 * Configuration modes:
 * - GITHUB_REPO_URL (singular): Single-repo mode, returns VaultManager
 * - GITHUB_REPO_URLS (plural): Multi-repo mode, returns MultiVaultManager
 * - Both set: Error (mutually exclusive)
 * - Neither set: Error (one is required)
 */
export function createStorageProviderFromEnv(): StorageProvider {
    const singleRepoUrl = process.env.GITHUB_REPO_URL
    const multiRepoUrls = process.env.GITHUB_REPO_URLS

    // Validate mutual exclusivity
    if (singleRepoUrl && multiRepoUrls) {
        throw new Error(
            'Cannot set both GITHUB_REPO_URL and GITHUB_REPO_URLS. ' +
                'Use GITHUB_REPO_URL for a single repository, ' +
                'or GITHUB_REPO_URLS for multiple repositories.',
        )
    }

    // Multi-repo mode
    if (multiRepoUrls) {
        console.log('[vault] Multi-repo mode enabled (GITHUB_REPO_URLS)')
        return createMultiVaultManagerFromEnv()
    }

    // Single-repo mode
    if (singleRepoUrl) {
        console.log('[vault] Single-repo mode (GITHUB_REPO_URL)')
        return createVaultManagerFromEnv()
    }

    // Neither set
    throw new Error(
        'Either GITHUB_REPO_URL or GITHUB_REPO_URLS must be set. ' +
            'Use GITHUB_REPO_URL for a single repository, ' +
            'or GITHUB_REPO_URLS (comma-separated) for multiple repositories.',
    )
}

/**
 * Check if we're in multi-repo mode
 */
export function isMultiRepoMode(): boolean {
    return !!process.env.GITHUB_REPO_URLS && !process.env.GITHUB_REPO_URL
}
