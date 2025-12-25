/**
 * Git command wrappers
 *
 * Includes timeout handling to prevent hung processes from accumulating
 * and causing "cannot fork()" resource exhaustion errors.
 */

import type { GitResult, CommitResult } from './types.js'

// Timeout constants (in milliseconds)
const GIT_OPERATION_TIMEOUT_MS = 30_000 // 30 seconds for most operations
const GIT_CLONE_TIMEOUT_MS = 120_000 // 2 minutes for clone (large repos)
const GIT_NETWORK_TIMEOUT_MS = 60_000 // 1 minute for push/pull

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
 * Execute a git command in the specified directory with timeout
 * Uses Bun.spawn for explicit process management and cleanup
 */
async function execGit(cwd: string, args: string[], timeoutMs: number = GIT_OPERATION_TIMEOUT_MS): Promise<GitResult> {
    const proc = Bun.spawn(['git', ...args], {
        cwd,
        stdout: 'pipe',
        stderr: 'pipe',
    })

    // Set up timeout to kill the process if it hangs
    const timeoutId = setTimeout(() => {
        try {
            proc.kill()
        } catch {
            // Process may have already exited
        }
    }, timeoutMs)

    try {
        // Wait for process to complete
        const exitCode = await proc.exited

        // Clear timeout since process completed
        clearTimeout(timeoutId)

        // Read stdout and stderr
        const stdout = await new Response(proc.stdout).text()
        const stderr = await new Response(proc.stderr).text()

        if (exitCode === 0) {
            return {
                success: true,
                output: stdout.trim(),
            }
        }

        return {
            success: false,
            output: '',
            error: sanitizeError(stderr || `Git exited with code ${exitCode}`, currentPat),
        }
    } catch (error) {
        clearTimeout(timeoutId)

        // Ensure process is killed on any error
        try {
            proc.kill()
        } catch {
            // Process may have already exited
        }

        const err = error as Error
        // Check if this was a timeout (process was killed)
        if (err.message?.includes('killed') || err.name === 'AbortError') {
            return {
                success: false,
                output: '',
                error: `Git operation timed out after ${timeoutMs}ms`,
            }
        }

        return {
            success: false,
            output: '',
            error: sanitizeError(err.message, currentPat),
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

    const proc = Bun.spawn(['git', 'clone', authenticatedUrl, localPath], {
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_ASKPASS: '',
        },
    })

    // Set up timeout for clone (longer than normal operations)
    const timeoutId = setTimeout(() => {
        try {
            proc.kill()
        } catch {
            // Process may have already exited
        }
    }, GIT_CLONE_TIMEOUT_MS)

    try {
        const exitCode = await proc.exited
        clearTimeout(timeoutId)

        const stdout = await new Response(proc.stdout).text()
        const stderr = await new Response(proc.stderr).text()

        if (exitCode === 0) {
            return {
                success: true,
                output: stdout.trim(),
            }
        }

        return {
            success: false,
            output: '',
            error: sanitizeError(stderr || `Git clone exited with code ${exitCode}`, pat),
        }
    } catch (error) {
        clearTimeout(timeoutId)

        try {
            proc.kill()
        } catch {
            // Process may have already exited
        }

        const err = error as Error
        if (err.message?.includes('killed') || err.name === 'AbortError') {
            return {
                success: false,
                output: '',
                error: `Git clone timed out after ${GIT_CLONE_TIMEOUT_MS}ms`,
            }
        }

        return {
            success: false,
            output: '',
            error: sanitizeError(err.message, pat),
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
    return execGit(cwd, args, GIT_NETWORK_TIMEOUT_MS)
}

/**
 * Push changes to remote
 */
export async function push(cwd: string): Promise<GitResult> {
    return execGit(cwd, ['push'], GIT_NETWORK_TIMEOUT_MS)
}

/**
 * Stage a file
 */
export async function add(cwd: string, filePath: string): Promise<GitResult> {
    return execGit(cwd, ['add', filePath])
}

/**
 * Configure git user for commits (should be called once during initialization)
 */
export async function configureUser(
    cwd: string,
    email: string = 'tether@localhost',
    name: string = 'Tether MCP',
): Promise<GitResult> {
    const emailResult = await execGit(cwd, ['config', 'user.email', email])
    if (!emailResult.success) {
        return emailResult
    }
    return execGit(cwd, ['config', 'user.name', name])
}

/**
 * Commit staged changes
 */
export async function commit(cwd: string, message: string): Promise<CommitResult> {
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
