import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { checkPreconditions, type PreconditionOptions } from './preconditions.ts'
import {
  localBranchAheadOfMain,
  localBranchExists,
  localBranchWithUnrelatedHistory,
  ordinaryClone,
  projectWithMainWorktree,
  git,
  remoteOnlyBranch,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

function optionsFor(cwd: string, branch: string): PreconditionOptions {
  return { cwd, branch, remote: 'origin', base: 'origin/main' }
}

function failureKinds(result: Awaited<ReturnType<typeof checkPreconditions>>) {
  if (result.ok) {
    return []
  }
  return result.failures.map((failure) => failure.kind)
}

describe('preconditions', () => {
  test('outside any git repository, it refuses and says so', async () => {
    const result = await checkPreconditions(optionsFor(repos.outsideAnyRepo, 'add-thing'))

    expect(failureKinds(result)).toEqual(['not-a-repository'])
  })

  test('in an ordinary clone, it refuses because the worktree would land inside the clone', async () => {
    const clone = await ordinaryClone(repos)

    const result = await checkPreconditions(optionsFor(clone, 'add-thing'))

    expect(failureKinds(result)).toEqual(['not-a-bare-repository'])
  })

  test('when the remote has no fetch line for its branches, it refuses and shows the command that adds one', async () => {
    await git(repos.projectRoot, 'config', '--unset-all', 'remote.origin.fetch')

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: false,
      failures: [
        {
          kind: 'missing-fetch-refspec',
          message: expect.stringContaining(
            "git config --add remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'",
          ),
        },
      ],
    })
  })

  test('when the base doesn\'t exist, it refuses and names the base', async () => {
    const result = await checkPreconditions({
      ...optionsFor(repos.projectRoot, 'add-thing'),
      base: 'origin/does-not-exist',
    })

    expect(result).toMatchObject({
      ok: false,
      failures: [
        { kind: 'base-not-found', message: expect.stringContaining('origin/does-not-exist') },
      ],
    })
  })

  test('when the base doesn\'t exist, the branch preconditions are skipped rather than counted against it', async () => {
    await localBranchAheadOfMain(repos, 'add-thing', ['a change'])

    const result = await checkPreconditions({
      ...optionsFor(repos.projectRoot, 'add-thing'),
      base: 'origin/does-not-exist',
    })

    expect(failureKinds(result)).toEqual(['base-not-found'])
  })

  test('with an invalid branch name, it refuses and names the branch', async () => {
    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'foo..bar'))

    expect(result).toMatchObject({
      ok: false,
      failures: [
        { kind: 'invalid-branch-name', message: expect.stringContaining('foo..bar') },
      ],
    })
  })

  test('when the target folder already exists, it refuses and shows the folder', async () => {
    const folder = join(repos.projectRoot, 'add-thing')
    mkdirSync(folder)

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: false,
      failures: [{ kind: 'folder-exists', path: folder }],
    })
  })

  test('when the branch exists locally, it refuses and shows its tip and distance from the base', async () => {
    await localBranchAheadOfMain(repos, 'add-thing', ['first change', 'second change'])

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: false,
      failures: [
        {
          kind: 'local-branch-exists',
          tip: {
            subject: 'second change',
            history: { kind: 'shared', ahead: 2, behind: 0 },
          },
        },
      ],
    })
  })

  test('when the local branch shares no history with the base, it refuses and says so', async () => {
    await localBranchWithUnrelatedHistory(repos, 'add-thing', 'format')

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: false,
      failures: [
        {
          kind: 'local-branch-exists',
          tip: { subject: 'format', history: { kind: 'unrelated' } },
        },
      ],
    })
  })

  test('when the branch exists on the remote, it refuses and shows its tip', async () => {
    await remoteOnlyBranch(repos, 'add-thing', 'colleague change')

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: false,
      failures: [
        {
          kind: 'remote-branch-exists',
          tip: {
            subject: 'colleague change',
            history: { kind: 'shared', ahead: 1, behind: 0 },
          },
        },
      ],
    })
  })

  test('when several preconditions are unmet, it reports all of them together', async () => {
    await localBranchAheadOfMain(repos, 'add-thing', ['a change'])
    mkdirSync(join(repos.projectRoot, 'add-thing'))

    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(failureKinds(result).sort()).toEqual(['folder-exists', 'local-branch-exists'])
  })

  test('when a precondition is unmet, no branch, worktree or folder is created', async () => {
    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'foo..bar'))

    expect(result.ok).toBe(false)
    expect(await localBranchExists(repos, 'foo..bar')).toBe(false)
    expect(existsSync(join(repos.projectRoot, 'foo..bar'))).toBe(false)
  })
})
