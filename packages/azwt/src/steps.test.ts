import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, expect, test } from 'vitest'
import { createWorktree } from './create-worktree.ts'
import {
  git,
  projectWithMainWorktree,
  pushToOriginWithoutFetching,
  recordingReporter,
  remoteBranchExists,
  startedSteps,
  writeWorktreeRc,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

afterEach(() => {
  repos.cleanUp()
})

async function upstreamOf(worktree: string, branch: string) {
  const result = await x('git', ['rev-parse', '--abbrev-ref', `${branch}@{upstream}`], {
    nodeOptions: { cwd: worktree },
  })
  return result.exitCode === 0 ? result.stdout.trim() : 'no upstream'
}

test('it creates the branch and checks it out in a worktree at the planned path', async () => {
  repos = await projectWithMainWorktree()

  const result = await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'feat/add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  const worktreePath = join(repos.projectRoot, 'feat-add-thing')
  expect(result).toMatchObject({ ok: true, worktreePath })
  expect(await git(worktreePath, 'branch', '--show-current')).toBe('feat/add-thing')
})

test('the new branch starts at the latest commit on origin, not at a stale local main', async () => {
  repos = await projectWithMainWorktree()
  const newestOnOrigin = await pushToOriginWithoutFetching(repos, 'main', 'newer work on origin')

  await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  const worktreePath = join(repos.projectRoot, 'add-thing')
  expect(await git(worktreePath, 'rev-parse', 'HEAD')).toBe(newestOnOrigin)
})

test('a given base starts the new branch from that base', async () => {
  repos = await projectWithMainWorktree()
  const releaseTip = await pushToOriginWithoutFetching(repos, 'release', 'release work')

  await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    base: 'origin/release',
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  const worktreePath = join(repos.projectRoot, 'add-thing')
  expect(await git(worktreePath, 'rev-parse', 'HEAD')).toBe(releaseTip)
})

test('it pushes the branch to origin and tracks it', async () => {
  repos = await projectWithMainWorktree()

  await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: true,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  const worktreePath = join(repos.projectRoot, 'add-thing')
  expect(await remoteBranchExists(repos, 'add-thing')).toBe(true)
  expect(await upstreamOf(worktreePath, 'add-thing')).toBe('origin/add-thing')
})

test('without pushing, the branch stays local and tracks nothing', async () => {
  repos = await projectWithMainWorktree()

  await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  const worktreePath = join(repos.projectRoot, 'add-thing')
  expect(await remoteBranchExists(repos, 'add-thing')).toBe(false)
  expect(await upstreamOf(worktreePath, 'add-thing')).toBe('no upstream')
})

test('the steps run in order: fetch, worktree, push, install, bootstrap, post-setup', async () => {
  repos = await projectWithMainWorktree({
    'package.json': JSON.stringify({ scripts: { bootstrap: 'node -e ""' } }),
  })
  writeWorktreeRc(repos, 'install_cmd="true"\npost_setup="true"\n')
  const reporter = recordingReporter()

  await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: true,
    reporter,
    logDir: repos.logDir,
  })

  expect(startedSteps(reporter)).toEqual([
    'fetch',
    'create-worktree',
    'push',
    'install',
    'bootstrap',
    'post-setup',
  ])
})
