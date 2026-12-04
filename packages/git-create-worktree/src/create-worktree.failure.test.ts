import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, describe, expect, test } from 'vitest'
import { createWorktree, type CreateWorktreeResult } from './create-worktree.ts'
import { formatFailureSummary, undoCommands } from './format.ts'
import {
  git,
  localBranchExists,
  projectWithMainWorktree,
  recordingReporter,
  remoteBranchExists,
  writeWorktreeRc,
  type TestRepos,
} from './test-repos.ts'

let repos: TestRepos

afterEach(() => {
  repos.cleanUp()
})

async function createAddThing(push: boolean) {
  return createWorktree({
    cwd: repos.projectRoot,
    target: { branch: 'add-thing' },
    push,
    reporter: recordingReporter(),
    logDir: repos.logDir,
  })
}

function stoppedPart(result: CreateWorktreeResult) {
  if (result.ok || result.reason === 'unmet-preconditions') {
    throw new Error(`Expected a stopped run, got ${JSON.stringify(result)}`)
  }
  return result
}

describe('what a failed run reports as created', () => {
  test('when post-setup fails, it lists the worktree and the branch, and says post-setup ran', async () => {
    repos = await projectWithMainWorktree()
    writeWorktreeRc(repos, 'post_setup="exit 3"\n')

    const result = await createAddThing(false)

    expect(result).toMatchObject({
      ok: false,
      reason: 'step-failed',
      step: 'post-setup',
      created: [
        { kind: 'branch', name: 'add-thing' },
        { kind: 'worktree', path: join(repos.projectRoot, 'add-thing') },
      ],
      postSetup: { kind: 'ran', command: 'exit 3' },
    })
  })

  test('when install fails after a push, it lists the remote branch too', async () => {
    repos = await projectWithMainWorktree()
    writeWorktreeRc(repos, 'install_cmd="exit 1"\n')

    const result = await createAddThing(true)

    expect(result).toMatchObject({
      ok: false,
      step: 'install',
      created: [
        { kind: 'branch', name: 'add-thing' },
        { kind: 'worktree', path: join(repos.projectRoot, 'add-thing') },
        { kind: 'remote-branch', remote: 'origin', name: 'add-thing' },
      ],
      postSetup: { kind: 'not-run' },
    })
  })

  test('when the fetch fails, nothing is listed', async () => {
    repos = await projectWithMainWorktree()
    await git(
      repos.projectRoot,
      'remote',
      'set-url',
      'origin',
      join(repos.outsideAnyRepo, 'gone.git'),
    )

    const result = await createAddThing(false)

    expect(result).toMatchObject({ ok: false, step: 'fetch', created: [] })
  })

  test('after a failure, the worktree and branch are still there, because the tool leaves the undo to you', async () => {
    repos = await projectWithMainWorktree()
    writeWorktreeRc(repos, 'post_setup="exit 3"\n')

    await createAddThing(false)

    expect(existsSync(join(repos.projectRoot, 'add-thing'))).toBe(true)
    expect(await localBranchExists(repos, 'add-thing')).toBe(true)
  })

  test('running the printed undo commands removes the worktree, the branch and the remote branch', async () => {
    repos = await projectWithMainWorktree()
    writeWorktreeRc(repos, 'install_cmd="exit 1"\n')
    const stopped = stoppedPart(await createAddThing(true))

    for (const command of undoCommands(stopped.created, stopped.projectRoot)) {
      await x('bash', ['-c', command], { throwOnError: true })
    }

    expect(existsSync(join(repos.projectRoot, 'add-thing'))).toBe(false)
    expect(await localBranchExists(repos, 'add-thing')).toBe(false)
    expect(await remoteBranchExists(repos, 'add-thing')).toBe(false)
  })
})

describe('the failure summary', () => {
  const projectRoot = '/p'
  const everything = [
    { kind: 'branch', name: 'add-thing' },
    { kind: 'worktree', path: '/p/add-thing' },
    { kind: 'remote-branch', remote: 'origin', name: 'add-thing' },
  ] as const

  test('each created thing is listed newest first, with its undo command under it', () => {
    const summary = formatFailureSummary({
      created: [...everything],
      projectRoot,
      postSetup: { kind: 'not-run' },
    })

    expect(summary.split('\n')).toEqual([
      'Created before stopping, newest first. To undo:',
      '• Remote branch origin/add-thing',
      '    git -C /p push origin --delete add-thing',
      '• Worktree /p/add-thing',
      '    git -C /p worktree remove --force /p/add-thing',
      '• Branch add-thing',
      '    git -C /p branch -D add-thing',
    ])
  })

  test('when post-setup ran, the summary names its command and warns about files outside the worktree', () => {
    const summary = formatFailureSummary({
      created: [...everything],
      projectRoot,
      postSetup: { kind: 'ran', command: '/setup.sh' },
    })

    expect(summary).toContain(
      'Post-setup ran /setup.sh and may have created files outside the worktree.',
    )
  })

  test('when post-setup did not run, the summary leaves the warning out', () => {
    const summary = formatFailureSummary({
      created: [...everything],
      projectRoot,
      postSetup: { kind: 'not-run' },
    })

    expect(summary).not.toContain('Post-setup')
  })

  test('when nothing was created, the summary says so', () => {
    const summary = formatFailureSummary({
      created: [],
      projectRoot,
      postSetup: { kind: 'not-run' },
    })

    expect(summary).toBe('Nothing was created.')
  })
})

describe('Ctrl-C', () => {
  const cli = join(import.meta.dirname, 'cli.ts')

  // A terminal sends Ctrl-C to the whole foreground process group, so the
  // tool runs in its own group and the signal goes to all of it.
  async function interruptDuringPostSetup() {
    repos = await projectWithMainWorktree()
    const marker = join(repos.projectRoot, 'add-thing', 'post-setup-started')
    writeWorktreeRc(repos, 'post_setup="touch post-setup-started; sleep 31.4159"\n')

    const proc = x(process.execPath, [cli, '-N', '-b', 'add-thing'], {
      nodeOptions: { cwd: repos.mainWorktree, detached: true },
    })
    const deadline = Date.now() + 15_000
    while (!existsSync(marker) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const pid = proc.pid
    if (pid === undefined) {
      throw new Error('The tool did not start.')
    }
    const interruptedAt = Date.now()
    process.kill(-pid, 'SIGINT')
    const result = await proc
    return { result, stoppedAfterMs: Date.now() - interruptedAt }
  }

  test('it stops within a second and exits with code 130', async () => {
    const { result, stoppedAfterMs } = await interruptDuringPostSetup()

    expect(stoppedAfterMs).toBeLessThan(1000)
    expect(result.exitCode).toBe(130)
  })

  test('it prints the undo commands on stderr and leaves stdout empty', async () => {
    const { result } = await interruptDuringPostSetup()

    expect(result.stdout).toBe('')
    expect(result.stderr).toContain(
      `git -C ${repos.projectRoot} worktree remove --force ${join(repos.projectRoot, 'add-thing')}`,
    )
  })

  test('the interrupted post-setup command is no longer running', async () => {
    await interruptDuringPostSetup()

    const stillRunning = await x('pgrep', ['-f', 'sleep 31.4159'])
    expect(stillRunning.stdout.trim()).toBe('')
  })
})

describe('failures in the middle steps', () => {
  test('when the push fails, the undo list leaves out the remote branch', async () => {
    repos = await projectWithMainWorktree()
    const hook = join(repos.origin, 'hooks', 'pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "rejected by test"\nexit 1\n', { mode: 0o755 })

    const result = await createAddThing(true)

    expect(result).toMatchObject({
      ok: false,
      step: 'push',
      created: [
        { kind: 'branch', name: 'add-thing' },
        { kind: 'worktree', path: join(repos.projectRoot, 'add-thing') },
      ],
    })
  })

  test('when the bootstrap script fails, the run stops there and lists the branch and worktree', async () => {
    repos = await projectWithMainWorktree({
      'package.json': JSON.stringify({ scripts: { bootstrap: 'node -e "process.exit(1)"' } }),
    })
    writeWorktreeRc(repos, 'install_cmd="true"\npost_setup="touch post-setup-ran"\n')

    const result = await createAddThing(false)

    expect(result).toMatchObject({
      ok: false,
      step: 'bootstrap',
      created: [
        { kind: 'branch', name: 'add-thing' },
        { kind: 'worktree', path: join(repos.projectRoot, 'add-thing') },
      ],
      postSetup: { kind: 'not-run' },
    })
    expect(existsSync(join(repos.projectRoot, 'add-thing', 'post-setup-ran'))).toBe(false)
  })
})
