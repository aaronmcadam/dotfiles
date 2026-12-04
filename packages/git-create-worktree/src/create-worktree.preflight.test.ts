import { afterEach, beforeEach, expect, test } from 'vitest'
import { createWorktree } from './create-worktree.ts'
import {
  projectWithMainWorktree,
  pushToOriginWithoutFetching,
  recordingReporter,
  startedSteps,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

test('a branch pushed to origin since the last fetch is still caught, because preflight fetches first', async () => {
  await pushToOriginWithoutFetching(repos, 'add-thing', 'colleague change')

  const result = await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  expect(result).toMatchObject({
    ok: false,
    reason: 'unmet-preconditions',
    failures: [{ kind: 'remote-branch-exists', tip: { subject: 'colleague change' } }],
  })
})

test('outside any git repository, it stops before fetching', async () => {
  const reporter = recordingReporter()

  const result = await createWorktree({
    cwd: repos.outsideAnyRepo,
    target: { branch: 'add-thing' },
    push: false,
    reporter,
    logDir: repos.logDir,
  })

  expect(result).toMatchObject({
    ok: false,
    reason: 'unmet-preconditions',
    failures: [{ kind: 'not-a-repository' }],
  })
  expect(startedSteps(reporter)).toEqual([])
})
