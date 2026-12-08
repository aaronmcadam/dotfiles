// The step runner: what each step reports, the log file, the account of the
// run, commands run through the system, and Ctrl-C. Commands use the fake
// system, except the cancel test, which kills a real, harmless process.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { fakeSystem, type FakeAnswers } from './fake-system.ts'
import { macSystem, type System } from './system.ts'
import { createRun, type RunEvent } from './run.ts'

// A run whose events are recorded and whose log goes to a fresh temp folder.
function startRun(labels: string[], answers: FakeAnswers = {}) {
  const events: RunEvent[] = []
  const logFile = join(mkdtempSync(join(tmpdir(), 'setup-run-')), 'run.log')
  const system = fakeSystem(answers)
  const run = createRun({ labels, reporter: (event) => events.push(event), logFile, system })
  return { run, events, logFile }
}

describe('step', () => {
  test("a step that returns 'already done' is reported as skipped, and the next step runs", async () => {
    const { run, events } = startRun(['Homebrew', 'Brewfile'])
    let brewfileRan = false

    await run.step('Homebrew', async () => 'already done')
    await run.step('Brewfile', async () => {
      brewfileRan = true
    })

    expect(events).toContainEqual({ type: 'skipped', step: 'Homebrew', reason: 'already done' })
    expect(brewfileRan).toBe(true)
  })

  test('a step that finishes is reported as started, then finished with its duration', async () => {
    const { run, events } = startRun(['Homebrew'])

    await run.step('Homebrew', async () => {})

    expect(events).toEqual([
      { type: 'started', step: 'Homebrew' },
      { type: 'finished', step: 'Homebrew', durationMs: expect.any(Number) },
    ])
  })

  test("a step that throws is reported as failed, later steps don't run, and the run says why", async () => {
    const { run, events, logFile } = startRun(['Homebrew', 'Brewfile', 'Fisher', 'chezmoi'])
    let fisherRan = false

    await run.step('Homebrew', async () => 'already done')
    await run.step('Brewfile', async () => {
      throw new Error('brew bundle exited with 1')
    })
    await run.step('Fisher', async () => {
      fisherRan = true
    })

    expect(events).toContainEqual({
      type: 'failed',
      step: 'Brewfile',
      message: 'brew bundle exited with 1',
    })
    expect(fisherRan).toBe(false)
    expect(run.result()).toEqual({
      ok: false,
      reason: 'step-failed',
      account: [
        { step: 'Homebrew', status: 'skipped' },
        { step: 'Brewfile', status: 'failed' },
        { step: 'Fisher', status: 'not run' },
        { step: 'chezmoi', status: 'not run' },
      ],
      logFile,
    })
  })

  test('a run where every step finishes or is skipped is ok', async () => {
    const { run } = startRun(['Homebrew', 'Brewfile'])

    await run.step('Homebrew', async () => 'already done')
    await run.step('Brewfile', async () => {})

    expect(run.result()).toEqual({ ok: true })
  })
})

describe('log', () => {
  test('writes a timestamped line to the log file, and reports nothing', async () => {
    const { run, events, logFile } = startRun([])

    run.log('sudo keep-alive: sudo -n -v exited with 1')

    expect(readFileSync(logFile, 'utf8')).toMatch(
      /^\S+ sudo keep-alive: sudo -n -v exited with 1\n$/,
    )
    expect(events).toEqual([])
  })
})

describe('output', () => {
  test('each line a step outputs reaches the reporter', async () => {
    const { run, events } = startRun(['Brewfile'])

    await run.step('Brewfile', async ({ output }) => {
      output('Installing fish')
      output('Installing mise')
    })

    expect(events.filter((event) => event.type === 'output')).toEqual([
      { type: 'output', step: 'Brewfile', line: 'Installing fish' },
      { type: 'output', step: 'Brewfile', line: 'Installing mise' },
    ])
  })
  test('the log file gets every event, output included, one line each', async () => {
    const { run, logFile } = startRun(['Homebrew', 'Brewfile'])

    await run.step('Homebrew', async () => 'already done')
    await run.step('Brewfile', async ({ output }) => {
      output('Installing fish')
      throw new Error('brew bundle exited with 1')
    })

    const withoutTimestamps = readFileSync(logFile, 'utf8').replace(/^\S+ /gm, '')
    expect(withoutTimestamps).toBe(
      [
        'Homebrew: started',
        'Homebrew: skipped (already done)',
        'Brewfile: started',
        'Brewfile: Installing fish',
        'Brewfile: failed: brew bundle exited with 1',
        '',
      ].join('\n'),
    )
  })
  test("a failed run's result names the log file", async () => {
    const { run, logFile } = startRun(['Brewfile'])

    await run.step('Brewfile', async () => {
      throw new Error('brew bundle exited with 1')
    })

    expect(run.result()).toMatchObject({ ok: false, logFile })
  })
  test('each log line starts with a timestamp', async () => {
    const { run, logFile } = startRun(['Homebrew'])

    await run.step('Homebrew', async () => 'already done')

    const lines = readFileSync(logFile, 'utf8').trimEnd().split('\n')
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z Homebrew: /)
    }
  })
  test("the log file's folder is created when it doesn't exist yet", async () => {
    const logFile = join(mkdtempSync(join(tmpdir(), 'setup-run-')), 'state', 'logs', 'run.log')
    const run = createRun({
      labels: ['Homebrew'],
      reporter: () => {},
      logFile,
      system: fakeSystem(),
    })

    await run.step('Homebrew', async () => 'already done')

    expect(readFileSync(logFile, 'utf8')).toContain('Homebrew: started')
  })
})

describe('exec', () => {
  test("a command's output lines reach the reporter, and a non-zero exit fails the step", async () => {
    const { run, events } = startRun(['Brewfile'], {
      runs: { 'brew bundle': { exitCode: 1, stdout: 'Installing fish\nError: no bottle\n' } },
    })

    await run.step('Brewfile', async ({ exec }) => {
      await exec('brew', ['bundle'])
    })

    expect(events.filter((event) => event.type !== 'started')).toEqual([
      { type: 'output', step: 'Brewfile', line: 'Installing fish' },
      { type: 'output', step: 'Brewfile', line: 'Error: no bottle' },
      { type: 'failed', step: 'Brewfile', message: 'brew bundle exited with 1' },
    ])
  })
})

describe('cancel', () => {
  // A harmless real process: prints its process ID, then waits until killed.
  const waitForever = ['-e', 'console.log(process.pid); setInterval(() => {}, 1000)']

  test('aborting while a command runs kills it, and the run is cancelled', async () => {
    const controller = new AbortController()
    const events: RunEvent[] = []
    let pid = 0
    const logFile = join(mkdtempSync(join(tmpdir(), 'setup-run-')), 'run.log')
    const run = createRun({
      labels: ['Brewfile', 'Fisher'],
      reporter: (event) => {
        events.push(event)
        if (event.type === 'output') {
          pid = Number(event.line)
          controller.abort()
        }
      },
      logFile,
      system: macSystem,
      signal: controller.signal,
    })

    await run.step('Brewfile', async ({ exec }) => {
      await exec(process.execPath, waitForever)
    })
    await run.step('Fisher', async () => {})

    expect(events).toContainEqual({ type: 'cancelled', step: 'Brewfile' })
    expect(run.result()).toEqual({
      ok: false,
      reason: 'cancelled',
      account: [
        { step: 'Brewfile', status: 'cancelled' },
        { step: 'Fisher', status: 'not run' },
      ],
      logFile,
    })
    expect(pid).toBeGreaterThan(0)
    expect(() => process.kill(pid, 0)).toThrow()
  })
  test('aborting between steps stops the run before the next step starts', async () => {
    const controller = new AbortController()
    const logFile = join(mkdtempSync(join(tmpdir(), 'setup-run-')), 'run.log')
    const run = createRun({
      labels: ['Homebrew', 'Brewfile'],
      reporter: () => {},
      logFile,
      system: fakeSystem(),
      signal: controller.signal,
    })
    let brewfileRan = false

    await run.step('Homebrew', async () => {
      controller.abort()
    })
    await run.step('Brewfile', async () => {
      brewfileRan = true
    })

    expect(brewfileRan).toBe(false)
    expect(run.result()).toEqual({
      ok: false,
      reason: 'cancelled',
      account: [
        { step: 'Homebrew', status: 'finished' },
        { step: 'Brewfile', status: 'not run' },
      ],
      logFile,
    })
  })
})

describe('interactive', () => {
  test('an interactive command is reported as started and finished around it, with none of its output', async () => {
    const { run, events } = startRun(['Login shell'], {
      runs: { 'chsh -s /opt/homebrew/bin/fish': { stdout: 'Changing shell for aaron.\n' } },
    })

    await run.step('Login shell', async ({ exec }) => {
      await exec('chsh', ['-s', '/opt/homebrew/bin/fish'], { interactive: true })
    })

    expect(events.map((event) => event.type)).toEqual([
      'started',
      'interactive-started',
      'interactive-finished',
      'finished',
    ])
    expect(events).toContainEqual({
      type: 'interactive-started',
      step: 'Login shell',
      command: 'chsh -s /opt/homebrew/bin/fish',
    })
    expect(events).toContainEqual({
      type: 'interactive-finished',
      step: 'Login shell',
      exitCode: 0,
    })
  })
  test('the log file records an interactive command and its exit code', async () => {
    const { run, logFile } = startRun(['Login shell'], {
      runs: { 'chsh -s /opt/homebrew/bin/fish': {} },
    })

    await run.step('Login shell', async ({ exec }) => {
      await exec('chsh', ['-s', '/opt/homebrew/bin/fish'], { interactive: true })
    })

    const log = readFileSync(logFile, 'utf8')
    expect(log).toContain(
      'Login shell: interactive command started: chsh -s /opt/homebrew/bin/fish',
    )
    expect(log).toContain('Login shell: interactive command finished (exit 0)')
  })

  test('an interactive command that exits non-zero fails its step', async () => {
    const { run, events } = startRun(['Login shell'], {
      runs: { 'chsh -s /opt/homebrew/bin/fish': { exitCode: 1 } },
    })

    await run.step('Login shell', async ({ exec }) => {
      await exec('chsh', ['-s', '/opt/homebrew/bin/fish'], { interactive: true })
    })

    expect(events).toContainEqual({
      type: 'failed',
      step: 'Login shell',
      message: 'chsh -s /opt/homebrew/bin/fish exited with 1',
    })
  })
})

describe('quiet', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  const minutes = (n: number) => n * 60_000
  const quietEvents = (events: RunEvent[]) => events.filter((event) => event.type === 'quiet')

  test('a step with no output for 2 minutes is reported as still running, and again every 2 minutes', async () => {
    vi.useFakeTimers()
    const { run, events } = startRun(['Brewfile'])

    await run.step('Brewfile', async () => {
      await vi.advanceTimersByTimeAsync(minutes(5))
    })

    expect(quietEvents(events)).toEqual([
      { type: 'quiet', step: 'Brewfile', quietMs: minutes(2) },
      { type: 'quiet', step: 'Brewfile', quietMs: minutes(4) },
    ])
  })

  test('output starts the 2 minutes again', async () => {
    vi.useFakeTimers()
    const { run, events } = startRun(['Brewfile'])

    await run.step('Brewfile', async ({ output }) => {
      await vi.advanceTimersByTimeAsync(minutes(1.5))
      output('Installing llvm')
      await vi.advanceTimersByTimeAsync(minutes(1.5))
      expect(quietEvents(events)).toEqual([])
      await vi.advanceTimersByTimeAsync(minutes(0.5))
    })

    expect(quietEvents(events)).toEqual([{ type: 'quiet', step: 'Brewfile', quietMs: minutes(2) }])
  })

  test('nothing is reported once the step has ended, even when it failed', async () => {
    vi.useFakeTimers()
    const { run, events } = startRun(['Brewfile', 'Neovim'])

    await run.step('Brewfile', async () => {
      throw new Error('brew bundle exited with 1')
    })
    await vi.advanceTimersByTimeAsync(minutes(10))

    expect(quietEvents(events)).toEqual([])
  })

  test('an interactive command is never reported as quiet: it may be waiting for you', async () => {
    vi.useFakeTimers()
    const fake = fakeSystem({ runs: { 'ssh-keygen -t ed25519': {} } })
    const system: System = {
      ...fake,
      async exec(command, args, options) {
        await vi.advanceTimersByTimeAsync(minutes(5))
        return fake.exec(command, args, options)
      },
    }
    const events: RunEvent[] = []
    const logFile = join(mkdtempSync(join(tmpdir(), 'setup-run-')), 'run.log')
    const run = createRun({ labels: ['SSH key'], reporter: (e) => events.push(e), logFile, system })

    await run.step('SSH key', async ({ exec }) => {
      await exec('ssh-keygen', ['-t', 'ed25519'], { interactive: true })
    })

    expect(quietEvents(events)).toEqual([])
  })

  test('the log file records it', async () => {
    vi.useFakeTimers()
    const { run, logFile } = startRun(['Brewfile'])

    await run.step('Brewfile', async () => {
      await vi.advanceTimersByTimeAsync(minutes(2))
    })

    expect(readFileSync(logFile, 'utf8')).toContain('Brewfile: still running, no output for 2m')
  })
})
