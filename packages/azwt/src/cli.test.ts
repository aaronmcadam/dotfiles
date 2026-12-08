import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  git,
  projectWithMainWorktree,
  pushToOriginWithoutFetching,
  remoteBranchExists,
  remoteOnlyBranch,
  type TestRepos,
} from './test-repos.ts'

const cli = join(import.meta.dirname, 'cli.ts')

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

async function runTool(...args: string[]) {
  return x(process.execPath, [cli, ...args], { nodeOptions: { cwd: repos.mainWorktree } })
}

test('an unknown flag exits with an error that names the flag', async () => {
  const result = await runTool('--frobnicate')

  expect(result.exitCode).not.toBe(0)
  expect(result.stderr).toContain('--frobnicate')
})

test('--help lists every flag', async () => {
  const result = await runTool('--help')

  expect(result.stderr).toContain('Usage: azwt [options] <branch>')
  expect(result.stderr).toContain('-B, --base')
  expect(result.stderr).toContain('-N, --no-create-upstream')
  expect(result.stderr).toContain('-v, --verbose')
  expect(result.stderr).toContain('-r, --remote-branch')
  // Commander wraps long descriptions, so compare without the line breaks.
  expect(result.stderr.replace(/\s+/g, ' ')).toContain(
    'create the worktree for a branch that already exists on the remote',
  )
  expect(result.stderr).not.toContain('--branch')
  expect(result.stderr).not.toContain('--prefix')
})

test('--help leaves stdout empty, so azwt never mistakes help text for a path', async () => {
  const result = await runTool('--help')

  expect(result.stdout).toBe('')
})

test('without a branch, it exits with an error that says what is missing', async () => {
  const result = await runTool()

  expect(result.exitCode).not.toBe(0)
  expect(result.stderr).toContain("missing required argument 'branch'")
})

test('a base given with -B is where the new branch starts', async () => {
  const releaseTip = await pushToOriginWithoutFetching(repos, 'release', 'release work')

  await runTool('-N', '-B', 'origin/release', 'add-thing')

  expect(await git(join(repos.projectRoot, 'add-thing'), 'rev-parse', 'HEAD')).toBe(releaseTip)
})

test('-N creates the worktree and leaves the branch unpushed', async () => {
  const result = await runTool('-N', 'add-thing')

  expect(result.exitCode).toBe(0)
  expect(await git(join(repos.projectRoot, 'add-thing'), 'branch', '--show-current')).toBe(
    'add-thing',
  )
  expect(await remoteBranchExists(repos, 'add-thing')).toBe(false)
})

test('-r creates the worktree for a branch already on origin and prints its path', async () => {
  await remoteOnlyBranch(repos, 'backend/fix-form', 'frontend fixes')

  const result = await runTool('-r', 'backend/fix-form')

  const worktreePath = join(repos.projectRoot, 'backend-fix-form')
  expect(result.exitCode).toBe(0)
  expect(result.stdout.trim()).toBe(worktreePath)
  expect(await git(worktreePath, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe(
    'origin/backend/fix-form',
  )
})

test('a bare word is the full branch name, and a nested name gets its folder in kebab case', async () => {
  const result = await runTool('-N', 'feat/x/y')

  const worktreePath = join(repos.projectRoot, 'feat-x-y')
  expect(result.exitCode).toBe(0)
  expect(result.stdout.trim()).toBe(worktreePath)
  expect(await git(worktreePath, 'branch', '--show-current')).toBe('feat/x/y')
})
