/**
 * Shared test utilities for vault tests
 */

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { $ } from 'bun'

/**
 * Helper to set up a git repo with signing disabled and a local bare remote
 */
export async function setupTestRepoWithRemote(repoDir: string, remoteDir: string): Promise<void> {
    // Create bare remote repo
    await $`git init --bare ${remoteDir}`.quiet()

    // Create local repo
    await $`git init ${repoDir}`.quiet()
    await $`git -C ${repoDir} config user.email "test@test.com"`.quiet()
    await $`git -C ${repoDir} config user.name "Test User"`.quiet()
    await $`git -C ${repoDir} config commit.gpgsign false`.quiet()
    await $`git -C ${repoDir} config tag.gpgsign false`.quiet()
    await $`git -C ${repoDir} config gpg.program /bin/true`.quiet()

    // Add remote
    await $`git -C ${repoDir} remote add origin ${remoteDir}`.quiet()

    // Create initial commit and push
    await writeFile(join(repoDir, 'README.md'), '# Test Repo\n')
    await $`git -C ${repoDir} add .`.quiet()
    await $`git -C ${repoDir} commit --no-gpg-sign -m "Initial commit"`.quiet()
    await $`git -C ${repoDir} push -u origin HEAD`.quiet()
}
