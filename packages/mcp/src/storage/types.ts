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
