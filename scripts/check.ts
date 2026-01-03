#!/usr/bin/env bun

import { $ } from 'bun'

const RED = '\x1b[0;31m'
const GREEN = '\x1b[0;32m'
const YELLOW = '\x1b[1;33m'
const CYAN = '\x1b[0;36m'
const DIM = '\x1b[2m'
const NC = '\x1b[0m'

interface Check {
    name: string
    command: string[]
    hint?: string
}

const checks: Check[] = [
    { name: 'typecheck', command: ['bun', 'run', 'typecheck'] },
    { name: 'lint', command: ['bun', 'run', 'lint'] },
    {
        name: 'format',
        command: ['bun', 'run', 'format:check'],
        hint: "run 'bun run format' to fix",
    },
    { name: 'test', command: ['bun', 'run', 'test'] },
    { name: 'build', command: ['bun', 'run', 'build:mcp'] },
]

interface CheckResult {
    name: string
    passed: boolean
    duration: number
    hint?: string
}

async function runCheck(check: Check): Promise<CheckResult> {
    const start = performance.now()

    try {
        await $`${check.command}`.quiet()
        return {
            name: check.name,
            passed: true,
            duration: performance.now() - start,
        }
    } catch {
        return {
            name: check.name,
            passed: false,
            duration: performance.now() - start,
            hint: check.hint,
        }
    }
}

function formatDuration(ms: number): string {
    if (ms < 1000) return `${Math.round(ms)}ms`
    return `${(ms / 1000).toFixed(1)}s`
}

async function main() {
    console.log(`\n${YELLOW}=== Running CI Checks ===${NC}\n`)

    const startTime = performance.now()

    console.log(`${CYAN}Running ${checks.length} checks in parallel...${NC}\n`)

    const results = await Promise.all(checks.map(runCheck))

    const totalDuration = performance.now() - startTime

    console.log(`${YELLOW}=== Results ===${NC}\n`)

    for (const result of results) {
        const icon = result.passed ? `${GREEN}✓${NC}` : `${RED}✗${NC}`
        const status = result.passed ? `${GREEN}passed${NC}` : `${RED}failed${NC}`
        const time = `${DIM}${formatDuration(result.duration)}${NC}`

        console.log(`  ${icon} ${result.name.padEnd(12)} ${status} ${time}`)

        if (!result.passed && result.hint) {
            console.log(`    ${DIM}${result.hint}${NC}`)
        }
    }

    const passed = results.filter(r => r.passed).length
    const failed = results.filter(r => !r.passed).length

    console.log(`\n${YELLOW}=== Summary ===${NC}\n`)
    console.log(`  Total time: ${formatDuration(totalDuration)}`)
    console.log(`  Passed: ${GREEN}${passed}${NC}`)

    if (failed > 0) {
        console.log(`  Failed: ${RED}${failed}${NC}`)
        const failedNames = results
            .filter(r => !r.passed)
            .map(r => r.name)
            .join(', ')
        console.log(`\n${RED}Failed checks: ${failedNames}${NC}\n`)
        process.exit(1)
    }

    console.log(`\n${GREEN}All checks passed! Ready to push.${NC}\n`)
}

main()
