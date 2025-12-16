/**
 * MCP Server Integration Tests
 *
 * Tests the MCP server tool registration and direct tool invocation.
 * These tests verify that tools are properly registered with correct schemas.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test'
import { createTestVault, createTestFile, createMockVaultManager, type TestVault } from '../setup.js'
import { createMcpServer } from '../../mcp/server.js'
import type { VaultManager } from '../../vault/index.js'

describe('MCP Server - Tool Registration', () => {
    let vault: TestVault
    let mockVaultManager: VaultManager

    beforeAll(async () => {
        vault = await createTestVault()
        mockVaultManager = createMockVaultManager(vault.path) as VaultManager
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should create MCP server successfully', () => {
        const server = createMcpServer(mockVaultManager)
        expect(server).toBeDefined()
    })

    it('should create multiple server instances', () => {
        const server1 = createMcpServer(mockVaultManager)
        const server2 = createMcpServer(mockVaultManager)
        expect(server1).toBeDefined()
        expect(server2).toBeDefined()
        expect(server1).not.toBe(server2)
    })
})

describe('MCP Server - Direct Tool Tests', () => {
    let vault: TestVault
    let mockVaultManager: VaultManager

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'test.md', '# Test File\n\nThis is content.\n')
        await createTestFile(vault.path, 'notes/note1.md', 'Note 1 content')
        await createTestFile(vault.path, 'notes/note2.md', 'Note 2 content')
        mockVaultManager = createMockVaultManager(vault.path) as VaultManager
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should create server with vault path accessible', () => {
        const server = createMcpServer(mockVaultManager)
        expect(server).toBeDefined()
        expect(mockVaultManager.path).toBe(vault.path)
    })
})

describe('MCP Tool Behavior - read_file', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'readable.md', 'Line 1\nLine 2\nLine 3\n')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use readFileFromVault directly', async () => {
        const { readFileFromVault } = await import('../../mcp/tools/read_file.js')

        const result = await readFileFromVault(vault.path, {
            file_path: 'readable.md',
        })

        expect(result.content).toContain('Line 1')
        expect(result.total_lines).toBe(4)
    })
})

describe('MCP Tool Behavior - write_file', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use writeFileToVault directly', async () => {
        const { writeFileToVault } = await import('../../mcp/tools/write_file.js')
        const mockManager = createMockVaultManager(vault.path)

        const result = await writeFileToVault(mockManager as VaultManager, {
            file_path: 'new-file.md',
            content: '# New File\n',
        })

        expect(result.success).toBe(true)
        // Response should NOT include storage-specific details like sha
        expect(result).not.toHaveProperty('sha')
    })
})

describe('MCP Tool Behavior - list_directory', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'file1.md', 'content1')
        await createTestFile(vault.path, 'file2.md', 'content2')
        await createTestFile(vault.path, 'subdir/file3.md', 'content3')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use listDirectoryInVault directly', async () => {
        const { listDirectoryInVault } = await import('../../mcp/tools/list_directory.js')

        const result = await listDirectoryInVault(vault.path, {})

        expect(result.entries.length).toBeGreaterThan(0)
        const names = result.entries.map(e => e.name)
        expect(names).toContain('file1.md')
        expect(names).toContain('file2.md')
        expect(names).toContain('subdir')
    })
})

describe('MCP Tool Behavior - glob', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'docs/a.md', 'a')
        await createTestFile(vault.path, 'docs/b.md', 'b')
        await createTestFile(vault.path, 'docs/c.txt', 'c')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use globInVault directly', async () => {
        const { globInVault } = await import('../../mcp/tools/glob.js')

        const result = await globInVault(vault.path, { pattern: '**/*.md' })

        expect(result.files.length).toBe(2)
    })
})

describe('MCP Tool Behavior - grep', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
        await createTestFile(vault.path, 'search/doc.md', 'The quick brown fox\njumps over the lazy dog\n')
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use grepInVault directly', async () => {
        const { grepInVault } = await import('../../mcp/tools/grep.js')

        const result = await grepInVault(vault.path, {
            pattern: 'quick',
            path: 'search',
            output_mode: 'content',
        })

        expect(result.matches.length).toBe(1)
        const matches = result.matches as { content: string }[]
        expect(matches[0].content).toContain('quick brown fox')
    })
})

describe('MCP Tool Behavior - edit_file', () => {
    let vault: TestVault

    beforeAll(async () => {
        vault = await createTestVault()
    })

    afterAll(async () => {
        await vault.cleanup()
    })

    it('should import and use editFileInVault directly', async () => {
        await createTestFile(vault.path, 'editable.md', 'Hello World')
        const { editFileInVault } = await import('../../mcp/tools/edit_file.js')
        const mockManager = createMockVaultManager(vault.path)

        const result = await editFileInVault(mockManager as VaultManager, {
            file_path: 'editable.md',
            old_string: 'World',
            new_string: 'Universe',
        })

        expect(result.success).toBe(true)
        expect(result.replacements).toBe(1)
    })
})
