/**
 * Storage module - abstracts the underlying storage mechanism
 *
 * This module provides a storage-agnostic interface for the MCP tools.
 * The default implementation uses Git/GitHub, but other providers can be added.
 */

export type { StorageProvider, StorageResult, StorageConfig } from './types.js'
export { GitStorageProvider, createGitStorageProviderFromEnv } from './git.js'
