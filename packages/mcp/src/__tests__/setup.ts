/**
 * Test setup utilities
 * Provides helpers for creating temporary test vaults
 */

import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface TestVault {
    path: string
    cleanup: () => Promise<void>
}

/**
 * Create a temporary test vault directory
 */
export async function createTestVault(): Promise<TestVault> {
    const path = await mkdtemp(join(tmpdir(), 'tether-test-'))

    return {
        path,
        cleanup: async () => {
            await rm(path, { recursive: true, force: true })
        },
    }
}

/**
 * Create a file in the test vault
 */
export async function createTestFile(vaultPath: string, filePath: string, content: string): Promise<string> {
    const absolutePath = join(vaultPath, filePath)
    const dir = join(absolutePath, '..')
    await mkdir(dir, { recursive: true })
    await writeFile(absolutePath, content, 'utf-8')
    return absolutePath
}

/**
 * Create a standard test vault with sample files
 */
export async function createPopulatedTestVault(): Promise<TestVault> {
    const vault = await createTestVault()

    // Create a variety of test files
    await createTestFile(vault.path, 'README.md', '# Test Vault\n\nThis is a test vault.\n')
    await createTestFile(vault.path, 'notes/daily/2024-01-01.md', '# Daily Note\n\nSome content here.\n')
    await createTestFile(vault.path, 'notes/daily/2024-01-02.md', '# Another Note\n\nMore content.\n')
    await createTestFile(vault.path, 'notes/projects/project-a.md', '# Project A\n\nProject description.\n')
    await createTestFile(vault.path, 'templates/daily.md', '# {{date}}\n\nTemplate content.\n')
    await createTestFile(vault.path, 'attachments/image.txt', 'placeholder for image\n')

    // Create a hidden file (should be skipped in listings)
    await createTestFile(vault.path, '.obsidian/config.json', '{"key": "value"}')

    return vault
}

/**
 * Mock VaultManager for tests that don't need actual git operations
 */
export function createMockVaultManager(vaultPath: string) {
    return {
        path: vaultPath,
        commitAndPush: async (_filePath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitMoveAndPush: async (_sourcePath: string, _destPath: string, _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        commitDirectoryMoveAndPush: async (_sourcePaths: string[], _destPaths: string[], _message: string) => ({
            success: true,
            sha: 'abc123def456',
            error: undefined,
        }),
        pull: async () => ({ success: true }),
        initialize: async () => {},
        onSessionConnect: async () => {},
    }
}

/**
 * Create a symlink in the test vault
 */
export async function createTestSymlink(vaultPath: string, linkPath: string, targetPath: string): Promise<string> {
    const absoluteLinkPath = join(vaultPath, linkPath)
    const dir = join(absoluteLinkPath, '..')
    await mkdir(dir, { recursive: true })
    await symlink(targetPath, absoluteLinkPath)
    return absoluteLinkPath
}

/**
 * Create a file outside the vault for symlink escape testing
 */
export async function createOutsideFile(content: string): Promise<{ path: string; cleanup: () => Promise<void> }> {
    const outsideDir = await mkdtemp(join(tmpdir(), 'tether-outside-'))
    const filePath = join(outsideDir, 'secret.txt')
    await writeFile(filePath, content, 'utf-8')
    return {
        path: filePath,
        cleanup: async () => {
            await rm(outsideDir, { recursive: true, force: true })
        },
    }
}
