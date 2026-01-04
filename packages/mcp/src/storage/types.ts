/**
 * Storage provider types - abstracts the underlying storage mechanism
 *
 * This interface allows the MCP tools to work with any storage backend:
 * - Git/GitHub (current implementation)
 * - S3
 * - iCloud
 * - Database
 * - Local filesystem
 */

import type { CommitResult } from '../vault/types.js'

/**
 * Result of a storage operation that modifies data
 */
export interface StorageResult {
    success: boolean
    error?: string
}

/**
 * Configuration for storage providers
 */
export interface StorageConfig {
    /** Local path where files are accessible */
    localPath: string
    /** Provider-specific configuration */
    [key: string]: unknown
}

/**
 * Abstract interface for storage providers
 *
 * Any storage backend must implement these methods to work with the MCP tools.
 * The interface is intentionally minimal - it only defines what the tools need.
 */
export interface StorageProvider {
    /**
     * Get the local path where files are accessible
     */
    readonly path: string

    /**
     * Initialize the storage provider (e.g., clone repo, connect to S3)
     */
    initialize(): Promise<void>

    /**
     * Persist changes for a file
     * Called after write/edit/delete operations to ensure changes are saved
     *
     * @param filePath - Path to the file that was changed (relative to vault root)
     * @param operation - Description of the operation (for logging/history)
     */
    persist(filePath: string, operation: string): Promise<StorageResult>

    /**
     * Sync with remote storage if stale
     * Called before read operations to ensure fresh data
     */
    syncIfStale(): Promise<void>

    /**
     * Full sync with remote storage
     * Called on session connect
     */
    sync(): Promise<StorageResult>

    /**
     * Called when a new session connects
     */
    onSessionConnect(): Promise<void>
}

/**
 * Extended storage provider interface for move operations
 *
 * This interface adds move-specific methods required for file/directory moves.
 * Both VaultManager and MultiVaultManager implement this interface.
 */
export interface MoveCapableProvider extends StorageProvider {
    /**
     * Commit and push a single file move
     * Stages both the deletion (source) and addition (destination) in one commit
     */
    commitMoveAndPush(sourcePath: string, destPath: string, message: string): Promise<CommitResult>

    /**
     * Commit and push a directory move
     * Stages all source file deletions and destination file additions in one commit
     */
    commitDirectoryMoveAndPush(sourcePaths: string[], destPaths: string[], message: string): Promise<CommitResult>

    /**
     * Move a file across repositories (multi-repo mode only)
     * Uses read-before-delete pattern for safety
     */
    moveAcrossRepos?(sourcePath: string, destPath: string): Promise<CommitResult>

    /**
     * Move a directory across repositories (multi-repo mode only)
     * Uses read-before-delete pattern for all files in the directory
     */
    moveDirectoryAcrossRepos?(sourcePath: string, destPath: string): Promise<CommitResult>
}

/**
 * Extended storage provider interface for copy operations
 *
 * This interface adds copy-specific methods required for file/directory copies.
 * Both VaultManager and MultiVaultManager implement this interface.
 */
export interface CopyCapableProvider extends StorageProvider {
    /**
     * Commit and push multiple file changes in a single commit
     * Used for directory copy operations
     */
    commitMultipleAndPush(paths: string[], message: string): Promise<CommitResult>

    /**
     * Copy a file across repositories (multi-repo mode only)
     * Reads source and writes to destination without modifying source
     */
    copyAcrossRepos?(sourcePath: string, destPath: string): Promise<CommitResult>

    /**
     * Copy a directory across repositories (multi-repo mode only)
     * Reads all source files and writes them to destination without modifying source
     */
    copyDirectoryAcrossRepos?(sourcePath: string, destPath: string): Promise<CommitResult>
}
