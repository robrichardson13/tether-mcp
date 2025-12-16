/**
 * Git command wrappers
 */

import { $ } from 'bun'
import type { GitResult, CommitResult } from './types.js'

/**
 * Sanitize error messages to remove sensitive data like PAT tokens
 */
function sanitizeError(error: string, pat?: string): string {
    let sanitized = error
    // Remove PAT from error messages if present
    if (pat && pat.length > 0) {
        sanitized = sanitized.replaceAll(pat, '[REDACTED]')
    }
    // Also sanitize any URLs with embedded credentials (pattern: https://TOKEN@)
    sanitized = sanitized.replace(/https:\/\/[^@\s]+@/g, 'https://[REDACTED]@')
    return sanitized
}

// Store PAT for error sanitization (set during clone)
let currentPat: string | undefined

/**
 * Execute a git command in the specified directory
 */
async function execGit(cwd: string, args: string[]): Promise<GitResult> {
    try {
        const result = await $`git ${args}`.cwd(cwd).quiet()
        return {
            success: true,
            output: result.text().trim(),
        }
    } catch (error) {
        const err = error as Error & { stderr?: { toString(): string } }
        const rawError = err.stderr?.toString() || err.message
        return {
            success: false,
            output: '',
            error: sanitizeError(rawError, currentPat),
        }
    }
}

/**
 * Clone a repository
 */
export async function clone(repoUrl: string, localPath: string, pat: string): Promise<GitResult> {
    // Store PAT for error sanitization in subsequent operations
    currentPat = pat

    // Insert PAT into URL for authentication
    const authenticatedUrl = repoUrl.replace('https://', `https://${pat}@`)

    try {
        // Disable git credential prompts - we use PAT embedded in URL
        const result = await $`git clone ${authenticatedUrl} ${localPath}`
            .env({ ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' })
            .quiet()
        return {
            success: true,
            output: result.text().trim(),
        }
    } catch (error) {
        const err = error as Error & { stderr?: { toString(): string } }
        const rawError = err.stderr?.toString() || err.message
        return {
            success: false,
            output: '',
            error: sanitizeError(rawError, pat),
        }
    }
}

/**
 * Set the PAT for error sanitization (used when vault already exists)
 */
export function setPat(pat: string): void {
    currentPat = pat
}

/**
 * Pull latest changes
 */
export async function pull(cwd: string, options: { rebase?: boolean } = {}): Promise<GitResult> {
    const args = ['pull']
    if (options.rebase) {
        args.push('--rebase')
    }
    return execGit(cwd, args)
}

/**
 * Push changes to remote
 */
export async function push(cwd: string): Promise<GitResult> {
    return execGit(cwd, ['push'])
}

/**
 * Stage a file
 */
export async function add(cwd: string, filePath: string): Promise<GitResult> {
    return execGit(cwd, ['add', filePath])
}

/**
 * Commit staged changes
 */
export async function commit(cwd: string, message: string): Promise<CommitResult> {
    // Configure git user if not set (for containers)
    await execGit(cwd, ['config', 'user.email', 'tether@localhost'])
    await execGit(cwd, ['config', 'user.name', 'Tether MCP'])

    const result = await execGit(cwd, ['commit', '-m', message])
    if (!result.success) {
        return {
            success: false,
            sha: '',
            error: result.error,
        }
    }

    // Get the commit SHA
    const shaResult = await execGit(cwd, ['rev-parse', 'HEAD'])
    return {
        success: true,
        sha: shaResult.output,
        error: result.error,
    }
}

/**
 * Check if directory is a git repository
 */
export async function isRepo(cwd: string): Promise<boolean> {
    const result = await execGit(cwd, ['rev-parse', '--git-dir'])
    return result.success
}

/**
 * Get current branch name
 */
export async function getCurrentBranch(cwd: string): Promise<string | null> {
    const result = await execGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
    return result.success ? result.output : null
}

/**
 * Get status of working directory
 */
export async function status(cwd: string): Promise<GitResult> {
    return execGit(cwd, ['status', '--porcelain'])
}

/**
 * Reset working directory to HEAD (discard all uncommitted changes)
 */
export async function resetHard(cwd: string): Promise<GitResult> {
    return execGit(cwd, ['reset', '--hard', 'HEAD'])
}

/**
 * Check if a rebase operation is in progress
 * Detects both normal rebase (rebase-merge) and git-am style rebase (rebase-apply)
 */
export async function isRebaseInProgress(cwd: string): Promise<boolean> {
    const { existsSync } = await import('node:fs')
    const { join } = await import('node:path')

    const rebaseMergeDir = join(cwd, '.git', 'rebase-merge')
    const rebaseApplyDir = join(cwd, '.git', 'rebase-apply')

    return existsSync(rebaseMergeDir) || existsSync(rebaseApplyDir)
}

/**
 * Abort an in-progress rebase operation
 */
export async function rebaseAbort(cwd: string): Promise<GitResult> {
    return execGit(cwd, ['rebase', '--abort'])
}
