export { VaultManager, createVaultManagerFromEnv } from './manager.js'
export type { VaultConfig, GitResult, CommitResult } from './types.js'

// Re-export storage provider types for convenience
export type { StorageProvider, StorageResult } from '../storage/types.js'
