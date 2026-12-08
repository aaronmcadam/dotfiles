// `setup`'s steps with the fake system, only where a step decides something. The last test runs only the home
// folder steps, with real chezmoi, on a fake home in a temp folder; needs
// `chezmoi` on the PATH.
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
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
const bundleInstall =
  '/opt/homebrew/bin/brew bundle --no-upgrade --file /Users/someone/dotfiles/brew/Brewfile'
const miseInstall = '/opt/homebrew/bin/mise -C /Users/someone install'
const agentBrowserChrome = '/opt/homebrew/bin/mise -C /Users/someone exec -- agent-browser install'
const dnsmasqRestart = 'sudo -A /opt/homebrew/bin/brew services restart dnsmasq'
const askpassDir = '/Users/someone/.local/state/dotfiles-setup/askpass'
const askpass = `${askpassDir}/askpass`
const sudoEnv = { SUDO_ASKPASS: askpass }
const pubKey = 'ssh-ed25519 AAAAthisMacsKey someone@mac'
const githubKeys = 'curl -fsSL https://github.com/aaronmcadam.keys'
const ghStatus = '/opt/homebrew/bin/gh auth status --hostname github.com'
const ghLogin =
  '/opt/homebrew/bin/gh auth login --hostname github.com --git-protocol ssh --web --skip-ssh-key --scopes admin:public_key'
const ghRefresh =
  '/opt/homebrew/bin/gh auth refresh --hostname github.com --scopes admin:public_key'
const ghAddKey =
  "/opt/homebrew/bin/gh ssh-key add /Users/someone/.ssh/id_ed25519.pub --title Someone's Mac"
const configPath = '/Users/someone/.config/chezmoi/chezmoi.toml'
const configDone = 'sourceDir = "/Users/someone/dotfiles"\nmode = "symlink"\n'
// Every command a run with nothing missing makes, answered with exit 0.
const runsOk = {
  'sudo -A -v': {},
  [bundleInstall]: {},
  '/opt/homebrew/bin/bob use stable': {},
  'chezmoi apply --no-tty': {},
  [miseInstall]: {},
  [agentBrowserChrome]: {},
  '/opt/homebrew/bin/fish -c type -q fisher; or curl -sL https://raw.githubusercontent.com/jorgebucaran/fisher/main/functions/fisher.fish | source; and fisher update':
    {},
  [dnsmasqRestart]: {},
  'sudo -A chsh -s /opt/homebrew/bin/fish someone': {},
  // This Mac's key is already on GitHub.
  [githubKeys]: { stdout: 'ssh-ed25519 AAAAanotherKey\nssh-ed25519 AAAAthisMacsKey\n' },
  'sudo -k': {},
}
// The files a step looks at before acting.
const filesDone = {
  '/etc/shells': '/bin/zsh\n/opt/homebrew/bin/fish\n',
  '/Users/someone/.ssh/id_ed25519': 'a key',
  '/Users/someone/.ssh/id_ed25519.pub': pubKey,
  '/opt/homebrew/etc/dnsmasq.conf': 'address=/.test/127.0.0.1\n',
  '/etc/resolver/test': 'nameserver 127.0.0.1\n',
}

const tempLog = () => join(mkdtempSync(join(tmpdir(), 'setup-steps-')), 'run.log')

async function setupWith(answers: FakeAnswers) {
  const events: RunEvent[] = []
  const system = fakeSystem({
    secrets: ['the password'],
    ...answers,
    files: { ...filesDone, ...answers.files },
    runs: { ...runsOk, ...answers.runs },
  })
  const run = createRun({
    labels: setupSteps,
    reporter: (e) => events.push(e),
    logFile: tempLog(),
    system,
  })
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
  test('asks once, keeps the password in a private askpass script, and checks it with sudo -A', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.asked).toEqual(['Password (for sudo): '])
    expect(system.modes[askpass]).toBe(0o700)
    expect(system.envs['sudo -A -v']).toEqual(sudoEnv)
  })

  test('the askpass script prints the password, quoted for the shell', async () => {
    const files: Record<string, string> = {}
    const fake = fakeSystem({ secrets: ["it's secret"], runs: { 'sudo -A -v': {} } })
    const system: System = {
      ...fake,
      remove() {},
      write(path, text, writeOptions) {
        files[path] = text
        fake.write(path, text, writeOptions)
      },
    }
    const run = createRun({ labels: setupSteps, reporter: () => {}, logFile: tempLog(), system })

    await setup(run, system, options)

    expect(files[askpass]).toBe("#!/bin/sh\nprintf '%s\\n' 'it'\\''s secret'\n")
  })

  // The fake system, where sudo -A -v succeeds only once the askpass script
  // holds the right password.
  function passwordChecked(secrets: string[]) {
    const fake = fakeSystem({
      secrets,
      runs: { ...runsOk },
      files: { ...filesDone, [configPath]: configDone },
    })
    const system: System = {
      ...fake,
      async exec(command, args, execOptions) {
        if ([command, ...args].join(' ') === 'sudo -A -v') {
          fake.calls.push('sudo -A -v')
          return { exitCode: fake.read(askpass)?.includes("'right'") ? 0 : 1 }
        }
        return fake.exec(command, args, execOptions)
      },
    }
    const run = createRun({ labels: setupSteps, reporter: () => {}, logFile: tempLog(), system })
    return { fake, system, run }
  }

  test('a wrong password is asked for again', async () => {
    const { fake, system, run } = passwordChecked(['wrong', 'right'])

    await setup(run, system, options)

    expect(fake.asked).toHaveLength(2)
    expect(run.result()).toEqual({ ok: true })
  })

  test('three wrong passwords fail the step', async () => {
    const { fake, system, run } = passwordChecked(['wrong', 'wrong', 'wrong', 'right'])

    await setup(run, system, options)

    expect(fake.asked).toHaveLength(3)
    expect(run.result()).toMatchObject({ ok: false, reason: 'step-failed' })
    expect(fake.calls).not.toContain(bundleInstall)
  })

  test('a leftover askpass folder is removed before asking', async () => {
    const { system } = await setupWith({ files: { [askpass]: 'from a crashed run' } })

    expect(system.calls.indexOf(`remove ${askpassDir}`)).toBeLessThan(
      system.calls.indexOf('ask Password (for sudo): '),
    )
  })
})

describe('sudo after Password', () => {
  test('brew bundle gets the askpass script, so Homebrew uses sudo -A', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.envs[bundleInstall]).toEqual(sudoEnv)
  })

  test("setup's own sudo commands use -A, without the terminal", async () => {
    const { system, events } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.envs['sudo -A chsh -s /opt/homebrew/bin/fish someone']).toEqual(sudoEnv)
    expect(system.envs[dnsmasqRestart]).toEqual(sudoEnv)
    expect(events.some((e) => e.type === 'interactive-started')).toBe(false)
  })

  test('the askpass folder is removed and sudo forgets the password when setup ends', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.calls.slice(-2)).toEqual([`remove ${askpassDir}`, 'sudo -k'])
    expect(system.exists(askpass)).toBe(false)
  })

  test('the same after a failed step', async () => {
    const { system, run } = await setupWith({
      files: { [configPath]: configDone },
      runs: { [bundleInstall]: { exitCode: 1 } },
    })

    expect(run.result()).toMatchObject({ ok: false, reason: 'step-failed' })
    expect(system.calls.slice(-2)).toEqual([`remove ${askpassDir}`, 'sudo -k'])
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

describe('agent-browser Chrome', () => {
  test("downloads agent-browser's Chrome through mise, after mise installs agent-browser", async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.calls.indexOf(agentBrowserChrome)).toBeGreaterThan(
      system.calls.indexOf(miseInstall),
    )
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
        'sudo -A sh -c mkdir -p /etc/resolver && printf "nameserver 127.0.0.1\\n" > "$1" sh /etc/resolver/test':
          {},
      },
    })

    expect(system.read('/opt/homebrew/etc/dnsmasq.conf')).toBe('address=/.test/127.0.0.1\n')
    expect(system.calls).toContainEqual(
      expect.stringMatching(/^sudo -A sh -c mkdir -p \/etc\/resolver/),
    )
    expect(system.calls).toContain(dnsmasqRestart)
  })

  // A restart as root re-takes root ownership of dnsmasq's Homebrew paths and
  // warns about it, so it only happens when .test names don't resolve yet.
  test('is skipped when demo.test already resolves: no sudo, no restart', async () => {
    const { system, events } = await setupWith({ hosts: ['demo.test'] })

    expect(events).toContainEqual(expect.objectContaining({ type: 'skipped', step: 'dnsmasq' }))
    expect(system.calls).not.toContain(dnsmasqRestart)
  })
})

describe('GitHub SSH key', () => {
  // Not on GitHub yet: the key list has only another Mac's key.
  const notOnGitHub = {
    [githubKeys]: { stdout: 'ssh-ed25519 AAAAanotherKey\n' },
    'scutil --get ComputerName': { stdout: "Someone's Mac\n" },
    [ghAddKey]: {},
  }

  test('is skipped when the key is listed on GitHub, without calling gh', async () => {
    const { system, events } = await setupWith({})

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'skipped', step: 'GitHub SSH key' }),
    )
    expect(system.calls.filter((c) => c.startsWith('/opt/homebrew/bin/gh'))).toEqual([])
  })

  test("logged out: logs in with the key permission, then adds the key with the Mac's name", async () => {
    const { system, events } = await setupWith({
      runs: { ...notOnGitHub, [ghStatus]: { exitCode: 1 }, [ghLogin]: {} },
    })

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'interactive-started', command: ghLogin }),
    )
    expect(system.calls).toContain(ghAddKey)
    expect(system.calls.indexOf(ghLogin)).toBeLessThan(system.calls.indexOf(ghAddKey))
  })

  // gh's git_protocol set to ssh first: with https, `gh auth refresh` asks to
  // set git up with gh's credentials, which would write to ~/.gitconfig (a
  // link into this repo). Seen on this Mac, 2026-12-08.
  const ghSshProtocol = '/opt/homebrew/bin/gh config set git_protocol ssh --host github.com'

  test('logged in: sets gh to ssh, then asks for the key permission instead of logging in', async () => {
    const { system, events } = await setupWith({
      runs: { ...notOnGitHub, [ghStatus]: {}, [ghSshProtocol]: {}, [ghRefresh]: {} },
    })

    expect(events).toContainEqual(
      expect.objectContaining({ type: 'interactive-started', command: ghRefresh }),
    )
    expect(system.calls.indexOf(ghSshProtocol)).toBeGreaterThan(-1)
    expect(system.calls.indexOf(ghSshProtocol)).toBeLessThan(system.calls.indexOf(ghRefresh))
    expect(system.calls).not.toContain(ghLogin)
    expect(system.calls).toContain(ghAddKey)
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
