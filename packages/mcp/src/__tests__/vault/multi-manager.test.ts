/**
 * Tests for MultiVaultManager and multi-repo support
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'bun:test'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseRepoName } from '../../vault/types.js'
import { MultiVaultManager, createMultiVaultManagerFromEnv } from '../../vault/multi-manager.js'
import { createStorageProviderFromEnv, isMultiRepoMode } from '../../vault/factory.js'
import { moveFileInVault } from '../../mcp/tools/move_file.js'
import {
    createTestFile,
    createMultiRepoTestVault,
    createMockMultiVaultManager,
    type MultiRepoTestVault,
} from '../setup.js'

describe('parseRepoName', () => {
    it('should parse repo name from standard URL', () => {
        expect(parseRepoName('https://github.com/user/notes')).toBe('notes')
    })

    it('should parse repo name from URL with .git suffix', () => {
        expect(parseRepoName('https://github.com/user/notes.git')).toBe('notes')
    })

    it('should parse repo name from URL with trailing slash', () => {
        expect(parseRepoName('https://github.com/user/notes/')).toBe('notes')
    })

    it('should parse repo name from URL with both .git and trailing slash', () => {
        expect(parseRepoName('https://github.com/user/notes.git/')).toBe('notes')
    })

    it('should handle hyphenated repo names', () => {
        expect(parseRepoName('https://github.com/user/my-awesome-notes')).toBe('my-awesome-notes')
    })

    it('should handle underscored repo names', () => {
        expect(parseRepoName('https://github.com/user/my_notes')).toBe('my_notes')
    })

    it('should throw on empty URL', () => {
        expect(() => parseRepoName('')).toThrow('Cannot parse repository name')
    })

    it('should throw on URL without path', () => {
        expect(() => parseRepoName('https://github.com/')).toThrow('Cannot parse repository name')
    })
})

describe('MultiVaultManager', () => {
    describe('constructor and path', () => {
        it('should expose base path', () => {
            const manager = new MultiVaultManager({
                repoUrls: ['https://github.com/user/notes.git'],
                pat: 'test-token',
                basePath: '/data/vault',
            })

            expect(manager.path).toBe('/data/vault')
        })
    })

    describe('routePath', () => {
        let manager: MultiVaultManager

        beforeEach(() => {
            manager = new MultiVaultManager({
                repoUrls: ['https://github.com/user/notes.git', 'https://github.com/user/docs.git'],
                pat: 'test-token',
                basePath: '/data/vault',
            })
        })

        it('should route empty path to virtual root', () => {
            const route = manager.routePath('')
            expect(route.repoName).toBeNull()
            expect(route.relativePath).toBe('')
            expect(route.manager).toBeNull()
        })

        it('should route root path with slashes to virtual root', () => {
            const route = manager.routePath('/')
            expect(route.repoName).toBeNull()
            expect(route.relativePath).toBe('')
        })

        it('should route repo-only path', () => {
            const route = manager.routePath('notes')
            expect(route.repoName).toBe('notes')
            expect(route.relativePath).toBe('')
            // Manager is null because we haven't initialized
            expect(route.manager).toBeNull()
        })

        it('should route path within repo', () => {
            const route = manager.routePath('notes/file.md')
            expect(route.repoName).toBe('notes')
            expect(route.relativePath).toBe('file.md')
        })

        it('should route nested path within repo', () => {
            const route = manager.routePath('notes/folder/subfolder/file.md')
            expect(route.repoName).toBe('notes')
            expect(route.relativePath).toBe('folder/subfolder/file.md')
        })

        it('should route path with leading slash', () => {
            const route = manager.routePath('/notes/file.md')
            expect(route.repoName).toBe('notes')
            expect(route.relativePath).toBe('file.md')
        })

        it('should route path with trailing slash', () => {
            const route = manager.routePath('notes/folder/')
            expect(route.repoName).toBe('notes')
            expect(route.relativePath).toBe('folder')
        })

        it('should route to non-existent repo (manager will be null)', () => {
            const route = manager.routePath('unknown/file.md')
            expect(route.repoName).toBe('unknown')
            expect(route.relativePath).toBe('file.md')
            expect(route.manager).toBeNull()
        })
    })

    describe('getRepoNames', () => {
        it('should return empty array before initialization', () => {
            const manager = new MultiVaultManager({
                repoUrls: ['https://github.com/user/notes.git', 'https://github.com/user/docs.git'],
                pat: 'test-token',
                basePath: '/data/vault',
            })

            // Before initialization, managers map is empty
            expect(manager.getRepoNames()).toEqual([])
        })
    })

    describe('isRepoRoot and isVirtualRoot', () => {
        let manager: MultiVaultManager

        beforeEach(() => {
            manager = new MultiVaultManager({
                repoUrls: ['https://github.com/user/notes.git'],
                pat: 'test-token',
                basePath: '/data/vault',
            })
        })

        it('should identify virtual root', () => {
            expect(manager.isVirtualRoot('')).toBe(true)
            expect(manager.isVirtualRoot('/')).toBe(true)
            expect(manager.isVirtualRoot('notes')).toBe(false)
        })

        it('should identify repo root before initialization', () => {
            // Before initialization, isRepoRoot returns false because manager is null
            expect(manager.isRepoRoot('notes')).toBe(false)
            expect(manager.isRepoRoot('notes/file.md')).toBe(false)
        })
    })
})

describe('createMultiVaultManagerFromEnv', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('should create manager from env vars', () => {
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/notes.git,https://github.com/user/docs.git'
        process.env.GITHUB_PAT = 'test-token'
        process.env.VAULT_PATH = '/custom/vault'

        const manager = createMultiVaultManagerFromEnv()

        expect(manager.path).toBe('/custom/vault')
    })

    it('should use default vault path when VAULT_PATH not set', () => {
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/notes.git'
        process.env.GITHUB_PAT = 'test-token'
        delete process.env.VAULT_PATH

        const manager = createMultiVaultManagerFromEnv()

        // Default is /data/vault when VAULT_PATH is not set
        expect(manager.path).toBe('/data/vault')
    })

    it('should throw if GITHUB_REPO_URLS is missing', () => {
        delete process.env.GITHUB_REPO_URLS
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createMultiVaultManagerFromEnv()).toThrow('GITHUB_REPO_URLS environment variable is required')
    })

    it('should throw if GITHUB_PAT is missing', () => {
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/notes.git'
        delete process.env.GITHUB_PAT

        expect(() => createMultiVaultManagerFromEnv()).toThrow('GITHUB_PAT environment variable is required')
    })

    it('should handle URLs with extra whitespace', () => {
        process.env.GITHUB_REPO_URLS = ' https://github.com/user/notes.git , https://github.com/user/docs.git '
        process.env.GITHUB_PAT = 'test-token'
        delete process.env.VAULT_PATH

        const manager = createMultiVaultManagerFromEnv()
        expect(manager.path).toBe('/data/vault')
    })

    it('should throw on empty GITHUB_REPO_URLS', () => {
        process.env.GITHUB_REPO_URLS = ''
        process.env.GITHUB_PAT = 'test-token'

        // Empty string is treated as "not set"
        expect(() => createMultiVaultManagerFromEnv()).toThrow('GITHUB_REPO_URLS environment variable is required')
    })

    it('should throw on whitespace-only GITHUB_REPO_URLS', () => {
        process.env.GITHUB_REPO_URLS = '  ,  ,  '
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createMultiVaultManagerFromEnv()).toThrow('GITHUB_REPO_URLS must contain at least one valid URL')
    })
})

describe('createStorageProviderFromEnv', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('should create VaultManager for GITHUB_REPO_URL', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/user/notes.git'
        delete process.env.GITHUB_REPO_URLS
        process.env.GITHUB_PAT = 'test-token'
        delete process.env.VAULT_PATH

        const provider = createStorageProviderFromEnv()

        expect(provider.path).toBe('/data/vault')
        // VaultManager doesn't have getRepoNames method
        expect('getRepoNames' in provider).toBe(false)
    })

    it('should create MultiVaultManager for GITHUB_REPO_URLS', () => {
        delete process.env.GITHUB_REPO_URL
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/notes.git,https://github.com/user/docs.git'
        process.env.GITHUB_PAT = 'test-token'
        delete process.env.VAULT_PATH

        const provider = createStorageProviderFromEnv()

        expect(provider.path).toBe('/data/vault')
        // MultiVaultManager has getRepoNames method
        expect('getRepoNames' in provider).toBe(true)
    })

    it('should throw if both GITHUB_REPO_URL and GITHUB_REPO_URLS are set', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/user/notes.git'
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/docs.git'
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createStorageProviderFromEnv()).toThrow('Cannot set both GITHUB_REPO_URL and GITHUB_REPO_URLS')
    })

    it('should throw if neither GITHUB_REPO_URL nor GITHUB_REPO_URLS are set', () => {
        delete process.env.GITHUB_REPO_URL
        delete process.env.GITHUB_REPO_URLS
        process.env.GITHUB_PAT = 'test-token'

        expect(() => createStorageProviderFromEnv()).toThrow('Either GITHUB_REPO_URL or GITHUB_REPO_URLS must be set')
    })
})

describe('isMultiRepoMode', () => {
    const originalEnv = { ...process.env }

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    it('should return true when GITHUB_REPO_URLS is set', () => {
        delete process.env.GITHUB_REPO_URL
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/notes.git'

        expect(isMultiRepoMode()).toBe(true)
    })

    it('should return false when GITHUB_REPO_URL is set', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/user/notes.git'
        delete process.env.GITHUB_REPO_URLS

        expect(isMultiRepoMode()).toBe(false)
    })

    it('should return false when both are set (invalid config)', () => {
        process.env.GITHUB_REPO_URL = 'https://github.com/user/notes.git'
        process.env.GITHUB_REPO_URLS = 'https://github.com/user/docs.git'

        expect(isMultiRepoMode()).toBe(false)
    })

    it('should return false when neither is set', () => {
        delete process.env.GITHUB_REPO_URL
        delete process.env.GITHUB_REPO_URLS

        expect(isMultiRepoMode()).toBe(false)
    })
})

describe('Cross-repo directory moves', () => {
    let multiVault: MultiRepoTestVault

    beforeAll(async () => {
        multiVault = await createMultiRepoTestVault(['notes', 'docs'])
    })

    afterAll(async () => {
        await multiVault.cleanup()
    })

    it('should move a directory from one repo to another', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        // Create source directory with files in 'notes' repo
        await createTestFile(multiVault.repos.get('notes')!, 'folder/file1.md', 'Content 1')
        await createTestFile(multiVault.repos.get('notes')!, 'folder/file2.md', 'Content 2')
        // Create destination parent directory in 'docs' repo
        await createTestFile(multiVault.repos.get('docs')!, '.gitkeep', '')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'notes/folder',
            destination_path: 'docs/moved-folder',
        })

        expect(result.success).toBe(true)
        expect(result.source_path).toBe('notes/folder')
        expect(result.destination_path).toBe('docs/moved-folder')

        // Verify source no longer exists
        await expect(access(join(multiVault.repos.get('notes')!, 'folder'))).rejects.toThrow()

        // Verify destination exists with correct content
        const content1 = await readFile(join(multiVault.repos.get('docs')!, 'moved-folder/file1.md'), 'utf-8')
        expect(content1).toBe('Content 1')
        const content2 = await readFile(join(multiVault.repos.get('docs')!, 'moved-folder/file2.md'), 'utf-8')
        expect(content2).toBe('Content 2')
    })

    it('should move a nested directory structure across repos', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        // Create nested source structure in 'notes' repo
        await createTestFile(multiVault.repos.get('notes')!, 'nested/level1/level2/deep.md', 'Deep content')
        await createTestFile(multiVault.repos.get('notes')!, 'nested/root.md', 'Root content')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'notes/nested',
            destination_path: 'docs/nested-moved',
        })

        expect(result.success).toBe(true)

        // Verify nested structure preserved in destination
        const deepContent = await readFile(
            join(multiVault.repos.get('docs')!, 'nested-moved/level1/level2/deep.md'),
            'utf-8',
        )
        expect(deepContent).toBe('Deep content')
        const rootContent = await readFile(join(multiVault.repos.get('docs')!, 'nested-moved/root.md'), 'utf-8')
        expect(rootContent).toBe('Root content')

        // Verify source removed
        await expect(access(join(multiVault.repos.get('notes')!, 'nested'))).rejects.toThrow()
    })

    it('should move a single file across repos', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        // Create single file in 'notes' repo
        await createTestFile(multiVault.repos.get('notes')!, 'single-file.md', 'Single file content')

        const result = await moveFileInVault(mockManager as any, {
            source_path: 'notes/single-file.md',
            destination_path: 'docs/single-file.md',
        })

        expect(result.success).toBe(true)

        // Verify file moved
        await expect(access(join(multiVault.repos.get('notes')!, 'single-file.md'))).rejects.toThrow()
        const content = await readFile(join(multiVault.repos.get('docs')!, 'single-file.md'), 'utf-8')
        expect(content).toBe('Single file content')
    })

    it('should throw error when source repo does not exist', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'nonexistent/folder',
                destination_path: 'docs/folder',
            }),
        ).rejects.toThrow("Repository 'nonexistent' not found")
    })

    it('should throw error when destination repo does not exist', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        await createTestFile(multiVault.repos.get('notes')!, 'exists/file.md', 'Content')

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'notes/exists',
                destination_path: 'nonexistent/folder',
            }),
        ).rejects.toThrow("Repository 'nonexistent' not found")
    })

    it('should throw error when destination already exists for directory move', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        // Create source in notes
        await createTestFile(multiVault.repos.get('notes')!, 'to-move/file.md', 'Content')
        // Create existing destination in docs
        await createTestFile(multiVault.repos.get('docs')!, 'already-exists/other.md', 'Other content')

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'notes/to-move',
                destination_path: 'docs/already-exists',
            }),
        ).rejects.toThrow('Destination already exists')
    })

    it('should throw error when source directory does not exist', async () => {
        const mockManager = createMockMultiVaultManager(multiVault)

        await expect(
            moveFileInVault(mockManager as any, {
                source_path: 'notes/does-not-exist',
                destination_path: 'docs/target',
            }),
        ).rejects.toThrow('Source not found')
    })
})
