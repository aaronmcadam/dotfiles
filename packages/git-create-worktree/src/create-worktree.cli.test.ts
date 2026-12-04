import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  git,
  projectWithMainWorktree,
  pushToOriginWithoutFetching,
  remoteBranchExists,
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

  expect(result.stderr).toContain('-b, --branch')
  expect(result.stderr).toContain('-B, --base')
  expect(result.stderr).toContain('-p, --prefix')
  expect(result.stderr).toContain('-N, --no-create-upstream')
  expect(result.stderr).toContain('-v, --verbose')
})

test('--help leaves stdout empty, so gwc never mistakes help text for a path', async () => {
  const result = await runTool('--help')

  expect(result.stdout).toBe('')
})

test('without a branch or a name, it exits with an error that says what is missing', async () => {
  const result = await runTool()

  expect(result.exitCode).not.toBe(0)
  expect(result.stderr).toContain('Give a branch with -b, or a name.')
})

test('a base given with -B is where the new branch starts', async () => {
  const releaseTip = await pushToOriginWithoutFetching(repos, 'release', 'release work')

  await runTool('-N', '-B', 'origin/release', '-b', 'add-thing')

  expect(await git(join(repos.projectRoot, 'add-thing'), 'rev-parse', 'HEAD')).toBe(releaseTip)
})

test('-N creates the worktree and leaves the branch unpushed', async () => {
  const result = await runTool('-N', '-b', 'add-thing')

  expect(result.exitCode).toBe(0)
  expect(await git(join(repos.projectRoot, 'add-thing'), 'branch', '--show-current')).toBe(
    'add-thing',
  )
  expect(await remoteBranchExists(repos, 'add-thing')).toBe(false)
})

test('-p and a name give a prefixed branch in a folder with the plain name', async () => {
  const result = await runTool('-N', '-p', 'team/', 'add-thing')

  expect(result.exitCode).toBe(0)
  expect(await git(join(repos.projectRoot, 'add-thing'), 'branch', '--show-current')).toBe(
    'team/add-thing',
  )
})
