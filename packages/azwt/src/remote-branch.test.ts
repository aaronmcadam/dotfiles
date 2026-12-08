// `-r` / `--remote-branch`: a worktree for a branch that already exists on the remote.
import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, expect, test } from 'vitest'
import { createWorktree } from './create-worktree.ts'
import {
  git,
  localBranchAheadOfMain,
  projectWithMainWorktree,
  recordingReporter,
  remoteOnlyBranch,
  startedSteps,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

afterEach(() => {
  repos.cleanUp()
})

function remoteBranch(branch: string, reporter = recordingReporter()) {
  return createWorktree({
    cwd: repos.projectRoot,
    target: { branch },
    remoteBranch: true,
    push: true,
    reporter,
    logDir: repos.logDir,
  })
}

async function upstreamOf(worktree: string) {
  const result = await x('git', ['rev-parse', '--abbrev-ref', '@{upstream}'], {
    nodeOptions: { cwd: worktree },
  })
  return result.exitCode === 0 ? result.stdout.trim() : 'no upstream'
}

test('a branch only on origin gets a worktree on a local branch that tracks it', async () => {
  repos = await projectWithMainWorktree()
  await remoteOnlyBranch(repos, 'backend/fix-form', 'frontend fixes')
  const pushedTip = await git(repos.projectRoot, 'rev-parse', 'origin/backend/fix-form')

  const result = await remoteBranch('backend/fix-form')

  const worktreePath = join(repos.projectRoot, 'backend-fix-form')
  expect(result).toMatchObject({
    ok: true,
    worktreePath,
    base: 'origin/backend/fix-form',
    baseCommit: pushedTip,
  })
  expect(await git(worktreePath, 'branch', '--show-current')).toBe('backend/fix-form')
  expect(await git(worktreePath, 'rev-parse', 'HEAD')).toBe(pushedTip)
  expect(await upstreamOf(worktreePath)).toBe('origin/backend/fix-form')
})

test("the branch is already on origin, so there's no push step", async () => {
  repos = await projectWithMainWorktree()
  await remoteOnlyBranch(repos, 'backend/fix-form', 'frontend fixes')
  const reporter = recordingReporter()

  await remoteBranch('backend/fix-form', reporter)

  expect(startedSteps(reporter)).toContain('create-worktree')
  expect(startedSteps(reporter)).not.toContain('push')
})

test("a branch that isn't on origin stops the run and says to drop -r", async () => {
  repos = await projectWithMainWorktree()

  const result = await remoteBranch('backend/fix-form')

  expect(result).toMatchObject({
    ok: false,
    reason: 'unmet-preconditions',
    failures: [{ kind: 'remote-branch-missing', message: expect.stringContaining('drop -r') }],
  })
})

test('a local branch of that name stops the run', async () => {
  repos = await projectWithMainWorktree()
  await localBranchAheadOfMain(repos, 'backend/fix-form', ['local work'])
  await git(repos.mainWorktree, 'push', 'origin', 'backend/fix-form')
  await git(repos.projectRoot, 'fetch', 'origin')

  const result = await remoteBranch('backend/fix-form')

  expect(result).toMatchObject({
    ok: false,
    failures: [
      {
        kind: 'local-branch-exists',
        message: expect.stringContaining('git branch -d backend/fix-form'),
      },
    ],
  })
})

test('a branch checked out in another worktree stops the run and gives the detach command', async () => {
  repos = await projectWithMainWorktree()
  await remoteOnlyBranch(repos, 'backend/fix-form', 'frontend fixes')
  const review = join(repos.projectRoot, 'review')
  await git(repos.projectRoot, 'worktree', 'add', review, 'backend/fix-form')

  const result = await remoteBranch('backend/fix-form')

  expect(result).toMatchObject({
    ok: false,
    failures: [
      {
        kind: 'branch-checked-out',
        path: review,
        message: expect.stringMatching(/git switch --detach.*git branch -d backend\/fix-form/),
      },
    ],
  })
})
