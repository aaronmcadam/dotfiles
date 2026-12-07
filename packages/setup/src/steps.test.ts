// `setup`'s steps with the fake system, only where a step decides something. The last test runs only the home
// folder steps, with real chezmoi, on a fake home in a temp folder; needs
// `chezmoi` on the PATH.
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { checkChezmoiConfig, checkDotfiles } from './checks.ts'
import { fakeSystem, type FakeAnswers } from './fake-system.ts'
import { createRun, type RunEvent } from './run.ts'
import type { System } from './system.ts'
import { homeFolderSteps, setup, setupSteps } from './steps.ts'
import { macSystem } from './system.ts'

const options = {
  home: '/Users/someone',
  source: '/Users/someone/dotfiles',
  shells: '/etc/shells',
  fish: '/opt/homebrew/bin/fish',
}
const bundleInstall = '/opt/homebrew/bin/brew bundle --file /Users/someone/dotfiles/brew/Brewfile'
const miseInstall = '/opt/homebrew/bin/mise -C /Users/someone install'
const dnsmasqRestart = 'sudo /opt/homebrew/bin/brew services restart dnsmasq'
const configPath = '/Users/someone/.config/chezmoi/chezmoi.toml'
const configDone = 'sourceDir = "/Users/someone/dotfiles"\nmode = "symlink"\n'
// Every command a run with nothing missing makes, answered with exit 0.
const runsOk = {
  'sudo -v': {},
  [bundleInstall]: {},
  '/opt/homebrew/bin/bob use stable': {},
  'chezmoi apply --no-tty': {},
  [miseInstall]: {},
  '/opt/homebrew/bin/fish -c type -q fisher; or curl -sL https://raw.githubusercontent.com/jorgebucaran/fisher/main/functions/fisher.fish | source; and fisher update':
    {},
  [dnsmasqRestart]: {},
  'sudo chsh -s /opt/homebrew/bin/fish someone': {},
}
// The files a step looks at before acting.
const filesDone = {
  '/etc/shells': '/bin/zsh\n/opt/homebrew/bin/fish\n',
  '/Users/someone/.ssh/id_ed25519': 'a key',
  '/opt/homebrew/etc/dnsmasq.conf': 'address=/.test/127.0.0.1\n',
  '/etc/resolver/test': 'nameserver 127.0.0.1\n',
}

async function setupWith(answers: FakeAnswers) {
  const events: RunEvent[] = []
  const system = fakeSystem({
    ...answers,
    files: { ...filesDone, ...answers.files },
    runs: { ...runsOk, ...answers.runs },
  })
  const logFile = join(mkdtempSync(join(tmpdir(), 'setup-steps-')), 'run.log')
  const run = createRun({ labels: setupSteps, reporter: (e) => events.push(e), logFile, system })
  await setup(run, system, options)
  return { system, run, events }
}

describe('setupSteps', () => {
  test('lists every step setup runs, in order', async () => {
    const { events } = await setupWith({
      files: { [configPath]: configDone },
    })

    const started = events.flatMap((e) => (e.type === 'started' ? [e.step] : []))
    expect(started).toEqual(setupSteps)
  })
})

describe('Password', () => {
  test('always asks first, with sudo -v, even when nothing else needs doing', async () => {
    const { system, events } = await setupWith({
      files: { [configPath]: configDone },
    })

    expect(system.calls[0]).toBe('sudo -v')
    expect(events).toContainEqual({
      type: 'interactive-started',
      step: 'Password',
      command: 'sudo -v',
    })
  })
})

describe('sudo keep-alive', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // The fake system, with `brew bundle` taking two (fake) minutes.
  function slowBrewfile(installExitCode: number, extraRuns: FakeAnswers['runs'] = {}) {
    const fake = fakeSystem({
      runs: {
        ...runsOk,
        [bundleInstall]: { exitCode: installExitCode },
        'sudo -n -v': {},
        ...extraRuns,
      },
      files: { ...filesDone, [configPath]: configDone },
    })
    const system: System = {
      ...fake,
      async exec(command, args, execOptions) {
        const result = await fake.exec(command, args, execOptions)
        if ([command, ...args].join(' ') === bundleInstall) {
          await vi.advanceTimersByTimeAsync(120_000)
        }
        return result
      },
    }
    const logFile = join(mkdtempSync(join(tmpdir(), 'setup-steps-')), 'run.log')
    const run = createRun({ labels: setupSteps, reporter: () => {}, logFile, system })
    const refreshes = () => fake.calls.filter((call) => call === 'sudo -n -v').length
    return { system, run, refreshes, logFile }
  }

  test('refreshes sudo every minute while later steps run, and stops when setup ends', async () => {
    vi.useFakeTimers()
    const { system, run, refreshes } = slowBrewfile(0)

    await setup(run, system, options)
    expect(refreshes()).toBe(2)

    await vi.advanceTimersByTimeAsync(180_000)
    expect(refreshes()).toBe(2)
  })

  test('a failed refresh is logged, and the run carries on', async () => {
    vi.useFakeTimers()
    const { system, run, logFile } = slowBrewfile(0, { 'sudo -n -v': { exitCode: 1 } })

    await setup(run, system, options)

    expect(run.result()).toEqual({ ok: true })
    expect(readFileSync(logFile, 'utf8')).toContain('sudo keep-alive: sudo -n -v exited with 1')
  })

  test('stops when a step fails', async () => {
    vi.useFakeTimers()
    const { system, run, refreshes } = slowBrewfile(1)

    await setup(run, system, options)
    expect(run.result()).toMatchObject({ ok: false, reason: 'step-failed' })
    const afterFailure = refreshes()

    await vi.advanceTimersByTimeAsync(180_000)
    expect(refreshes()).toBe(afterFailure)
  })
})

describe('chezmoi config', () => {
  test('is written, pointing at the repo in symlink mode, when missing', async () => {
    const { system } = await setupWith({})

    expect(system.read(configPath)).toBe(configDone)
  })
})

describe('Dotfiles', () => {
  test('always runs chezmoi apply, never letting it prompt', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.calls).toContain('chezmoi apply --no-tty')
  })
})

describe('mise tools', () => {
  test('installs from the home folder, so no project config is read', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.calls).toContain(miseInstall)
  })
})

describe('SSH key', () => {
  test('fails without making a key when ~/.ssh is a link', async () => {
    const { system, events } = await setupWith({
      files: { '/Users/someone/.ssh/id_ed25519': undefined as unknown as string },
      links: ['/Users/someone/.ssh'],
    })

    expect(events).toContainEqual(expect.objectContaining({ type: 'failed', step: 'SSH key' }))
    expect(system.calls.some((call) => call.startsWith('ssh-keygen'))).toBe(false)
  })
})

describe('dnsmasq', () => {
  test('adds only what is missing, then restarts dnsmasq', async () => {
    const { system } = await setupWith({
      files: {
        '/etc/resolver/test': undefined as unknown as string,
      },
      runs: {
        'sudo sh -c mkdir -p /etc/resolver && printf "nameserver 127.0.0.1\\n" > "$1" sh /etc/resolver/test':
          {},
      },
    })

    expect(system.read('/opt/homebrew/etc/dnsmasq.conf')).toBe('address=/.test/127.0.0.1\n')
    expect(system.calls).toContainEqual(
      expect.stringMatching(/^sudo sh -c mkdir -p \/etc\/resolver/),
    )
    expect(system.calls).toContain(dnsmasqRestart)
  })
})

describe('on a fake home, with real chezmoi', () => {
  test('the home folder steps on an empty home leave chezmoi config and Dotfiles done', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'setup-home-')))
    const fakeHomeOptions = { home, source: resolve(import.meta.dirname, '../../..') }
    const run = createRun({
      labels: ['chezmoi config', 'Dotfiles'],
      reporter: () => {},
      logFile: join(home, 'run.log'),
      system: macSystem,
    })

    await homeFolderSteps(run, macSystem, fakeHomeOptions)

    expect(run.result()).toEqual({ ok: true })
    expect(checkChezmoiConfig(macSystem, fakeHomeOptions).state).toBe('done')
    expect((await checkDotfiles(macSystem, fakeHomeOptions)).state).toBe('done')
  })
})
