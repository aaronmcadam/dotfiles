import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { parseWorktreeRc } from './config.ts'
import { createWorktree } from './create-worktree.ts'
import {
  git,
  projectWithMainWorktree,
  pushToOriginWithoutFetching,
  recordingReporter,
  writeWorktreeRc,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

test('.worktreerc is read from the project root when the tool runs inside a worktree', async () => {
  writeWorktreeRc(repos, 'install_cmd="touch configured-from-root"\n')

  await createWorktree({
    cwd: repos.mainWorktree,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  expect(existsSync(join(repos.projectRoot, 'add-thing', 'configured-from-root'))).toBe(true)
})

test('without .worktreerc, the branch starts from origin/main', async () => {
  const result = await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  expect(result).toMatchObject({ ok: true, base: 'origin/main' })
})

test('trunk= in .worktreerc sets the branch the new one starts from', async () => {
  const releaseTip = await pushToOriginWithoutFetching(repos, 'release', 'release work')
  writeWorktreeRc(repos, 'trunk=release\n')

  const result = await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  expect(result).toMatchObject({ ok: true, base: 'origin/release', baseCommit: releaseTip })
})

test('remote= in .worktreerc sets the remote it fetches from and starts from', async () => {
  await git(repos.projectRoot, 'remote', 'add', 'upstream', repos.origin)
  await git(
    repos.projectRoot,
    'config',
    'remote.upstream.fetch',
    '+refs/heads/*:refs/remotes/upstream/*',
  )
  writeWorktreeRc(repos, 'remote=upstream\n')

  const result = await createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push: false,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })

  expect(result).toMatchObject({ ok: true, base: 'upstream/main' })
})

test('.worktreerc comment lines are skipped', () => {
  expect(parseWorktreeRc('# trunk=release\ntrunk=main\n')).toEqual({ trunk: 'main' })
})

test('.worktreerc lines without an equals sign are skipped', () => {
  expect(parseWorktreeRc('not a setting\ntrunk=main\n')).toEqual({ trunk: 'main' })
})

test('.worktreerc values lose single quotes as well as double quotes', () => {
  expect(parseWorktreeRc(`post_setup='./setup.sh'\ninstall_cmd="pnpm install"\n`)).toEqual({
    post_setup: './setup.sh',
    install_cmd: 'pnpm install',
  })
})
