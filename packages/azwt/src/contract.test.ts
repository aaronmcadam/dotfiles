import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { projectWithMainWorktree, type TestRepos } from './test-repos.ts'

// `azwt` (the fish function) runs the tool and `cd`s into whatever it prints on stdout, so stdout
// must hold the worktree path and nothing else.
const cli = join(import.meta.dirname, 'cli.ts')

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

async function runTool(cwd: string, ...args: string[]) {
  return x(process.execPath, [cli, ...args], { nodeOptions: { cwd } })
}

test('on success, stdout is exactly one line: the absolute worktree path', async () => {
  const result = await runTool(repos.mainWorktree, '-N', 'add-thing')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toBe(`${join(repos.projectRoot, 'add-thing')}\n`)
})

test('on failure, stdout is empty and the exit code is non-zero', async () => {
  mkdirSync(join(repos.projectRoot, 'add-thing'))

  const result = await runTool(repos.mainWorktree, '-N', 'add-thing')

  expect(result.exitCode).not.toBe(0)
  expect(result.stdout).toBe('')
})
