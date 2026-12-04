import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { createWorktree } from './create-worktree.ts'
import {
  formatDuration,
  formatRunningStep,
  formatUnmetPreconditions,
  remoteHost,
} from './format.ts'
import type { Failure } from './preconditions.ts'
import {
  git,
  projectWithMainWorktree,
  recordingReporter,
  writeWorktreeRc,
  type TestRepos,
} from './test-repos.ts'

describe('network steps name the host they wait on', () => {
  test('an ssh URL with a port gives the host and port', () => {
    expect(remoteHost('ssh://git@git.example.com:1337/team/project.git')).toBe(
      'git.example.com:1337',
    )
  })

  test('a scp-style URL gives the host', () => {
    expect(remoteHost('git@github.com:org/repo.git')).toBe('github.com')
  })

  test('an https URL gives the host', () => {
    expect(remoteHost('https://github.com/org/repo.git')).toBe('github.com')
  })

  test('a local path gives the path itself', () => {
    expect(remoteHost('/tmp/origin.git')).toBe('/tmp/origin.git')
  })
})

describe('running and finished steps', () => {
  test('a running network step shows its elapsed time and how to stop it', () => {
    const line = formatRunningStep({
      label: 'Pushing to git.example.com:1337',
      elapsedMs: 12_000,
      network: true,
    })

    expect(line).toBe('Pushing to git.example.com:1337 · 12.0s · Ctrl-C to stop')
  })

  test('a running local step shows its elapsed time without the stop hint', () => {
    const line = formatRunningStep({
      label: 'Installing dependencies',
      elapsedMs: 3_400,
      network: false,
    })

    expect(line).toBe('Installing dependencies · 3.4s')
  })

  test('a duration under a minute shows seconds with one decimal', () => {
    expect(formatDuration(850)).toBe('0.9s')
  })

  test('a duration over a minute shows minutes and whole seconds', () => {
    expect(formatDuration(75_000)).toBe('1m 15s')
  })
})

describe('what a run reports', () => {
  let repos: TestRepos
  let logDir: string

  afterEach(() => {
    repos.cleanUp()
    rmSync(logDir, { recursive: true, force: true })
  })

  async function setUp() {
    repos = await projectWithMainWorktree()
    logDir = mkdtempSync(join(tmpdir(), 'gcw-logs-'))
  }

  test('the fetch and push steps name the remote they talk to', async () => {
    await setUp()
    const reporter = recordingReporter()

    await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: true,
      reporter,
      logDir,
    })

    const labels = reporter.events.flatMap((event) =>
      event.type === 'step-started' ? [event.label] : [],
    )
    expect(labels).toContain(`Fetching from ${repos.origin}`)
    expect(labels).toContain(`Pushing to ${repos.origin}`)
  })

  test("every step's output lines end up in the log file", async () => {
    await setUp()
    writeWorktreeRc(repos, 'install_cmd="echo installing now"\npost_setup="echo setting up now"\n')

    const result = await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: false,
      reporter: recordingReporter(),
      logDir,
    })

    expect(result.ok).toBe(true)
    const logPath = result.ok ? result.logPath : ''
    const log = readFileSync(logPath, 'utf8')
    expect(log).toContain('installing now')
    expect(log).toContain('setting up now')
  })

  test('when a step fails, the result names the step and the log file that holds its output', async () => {
    await setUp()
    writeWorktreeRc(repos, 'post_setup="echo boom; exit 3"\n')

    const result = await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: false,
      reporter: recordingReporter(),
      logDir,
    })

    expect(result).toMatchObject({ ok: false, reason: 'step-failed', step: 'post-setup' })
    const logPath = !result.ok && result.reason === 'step-failed' ? result.logPath : ''
    expect(existsSync(logPath)).toBe(true)
    expect(readFileSync(logPath, 'utf8')).toContain('boom')
  })

  test('a successful run reports the path, branch, base commit, upstream and total time', async () => {
    await setUp()

    const result = await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: true,
      reporter: recordingReporter(),
      logDir,
    })

    const baseCommit = await git(repos.projectRoot, 'rev-parse', 'origin/main')
    expect(result).toMatchObject({
      ok: true,
      worktreePath: join(repos.projectRoot, 'add-thing'),
      branch: 'add-thing',
      baseCommit,
      upstream: { kind: 'pushed', ref: 'origin/add-thing' },
      durationMs: expect.any(Number),
    })
  })

  test('without pushing, the summary says the branch was not pushed', async () => {
    await setUp()

    const result = await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: false,
      reporter: recordingReporter(),
      logDir,
    })

    expect(result).toMatchObject({ ok: true, upstream: { kind: 'not-pushed' } })
  })
})

describe('reporting unmet preconditions', () => {
  const sharedTip = {
    hash: 'd39d78b',
    date: '2026-09-15',
    subject: 'format',
    history: { kind: 'shared', ahead: 2, behind: 0 },
  } as const

  test('an existing local branch shows its tip and its distance from the base', () => {
    const failures: Failure[] = [
      {
        kind: 'local-branch-exists',
        message: 'The branch add-thing already exists locally.',
        tip: sharedTip,
      },
    ]

    const report = formatUnmetPreconditions(failures, 'origin/main')

    expect(report).toContain('The branch add-thing already exists locally.')
    expect(report).toContain('d39d78b 2026-09-15 format')
    expect(report).toContain('2 ahead, 0 behind origin/main')
  })

  test('a branch with no shared history says so instead of giving counts', () => {
    const failures: Failure[] = [
      {
        kind: 'local-branch-exists',
        message: 'The branch add-thing already exists locally.',
        tip: { ...sharedTip, history: { kind: 'unrelated' } },
      },
    ]

    const report = formatUnmetPreconditions(failures, 'origin/main')

    expect(report).toContain('shares no history with origin/main')
    expect(report).not.toContain('ahead')
  })

  test('a branch on the remote is shown the same way, labelled as being on the remote', () => {
    const failures: Failure[] = [
      {
        kind: 'remote-branch-exists',
        message: 'The branch add-thing already exists on origin.',
        tip: sharedTip,
      },
    ]

    const report = formatUnmetPreconditions(failures, 'origin/main')

    expect(report).toContain('already exists on origin.')
    expect(report).toContain('d39d78b 2026-09-15 format')
  })

  test('each unmet precondition starts its own bulleted line, with branch details indented under it', () => {
    const failures: Failure[] = [
      {
        kind: 'folder-exists',
        message: 'The folder /p/add-thing already exists.',
        path: '/p/add-thing',
      },
      {
        kind: 'local-branch-exists',
        message: 'The branch add-thing already exists locally.',
        tip: sharedTip,
      },
    ]

    const report = formatUnmetPreconditions(failures, 'origin/main')

    expect(report.split('\n')).toEqual([
      '• The folder /p/add-thing already exists.',
      '• The branch add-thing already exists locally.',
      '    d39d78b 2026-09-15 format',
      '    2 ahead, 0 behind origin/main',
    ])
  })

  test('several unmet preconditions are all listed in one report', () => {
    const failures: Failure[] = [
      {
        kind: 'folder-exists',
        message: 'The folder /p/add-thing already exists.',
        path: '/p/add-thing',
      },
      {
        kind: 'local-branch-exists',
        message: 'The branch add-thing already exists locally.',
        tip: sharedTip,
      },
    ]

    const report = formatUnmetPreconditions(failures, 'origin/main')

    expect(report).toContain('The folder /p/add-thing already exists.')
    expect(report).toContain('The branch add-thing already exists locally.')
  })
})
