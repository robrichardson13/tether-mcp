export { VaultManager, createVaultManagerFromEnv } from './manager.js'
export { MultiVaultManager, createMultiVaultManagerFromEnv } from './multi-manager.js'
export { createStorageProviderFromEnv, isMultiRepoMode } from './factory.js'
export { parseRepoName } from './types.js'
export type { VaultConfig, GitResult, CommitResult, MultiVaultConfig } from './types.js'

// Re-export storage provider types for convenience
export type { StorageProvider, StorageResult } from '../storage/types.js'
