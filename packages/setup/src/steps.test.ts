// `setup`'s steps with the fake system: which commands each step runs, and
// when a step is skipped as already done. The last test runs real chezmoi on a
// fake home in a temp folder; needs `chezmoi` on the PATH.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { checkChezmoiConfig, checkDotfiles } from './checks.ts'
import { fakeSystem, type FakeAnswers } from './fake-system.ts'
import { createRun, type RunEvent } from './run.ts'
import { setup, setupSteps } from './steps.ts'
import { macSystem } from './system.ts'

const options = {
  home: '/Users/someone',
  source: '/Users/someone/dotfiles',
  shells: '/etc/shells',
  fish: '/opt/homebrew/bin/fish',
}
const configPath = '/Users/someone/.config/chezmoi/chezmoi.toml'
const configDone = 'sourceDir = "/Users/someone/dotfiles"\nmode = "symlink"\n'

async function setupWith(answers: FakeAnswers) {
  const events: RunEvent[] = []
  const system = fakeSystem({ runs: { 'chezmoi apply --no-tty': {} }, ...answers })
  const logFile = join(mkdtempSync(join(tmpdir(), 'setup-steps-')), 'run.log')
  const run = createRun({ labels: setupSteps, reporter: (e) => events.push(e), logFile, system })
  await setup(run, system, options)
  const skipped = events.flatMap((e) => (e.type === 'skipped' ? [e.step] : []))
  return { system, run, skipped }
}

describe('chezmoi config', () => {
  test('is written, pointing at the repo in symlink mode, when missing', async () => {
    const { system } = await setupWith({})

    expect(system.read(configPath)).toBe(configDone)
  })

  test('is skipped when it already points at the repo', async () => {
    const { skipped } = await setupWith({ files: { [configPath]: configDone } })

    expect(skipped).toContain('chezmoi config')
  })
})

describe('Dotfiles', () => {
  test('always runs chezmoi apply, never letting it prompt', async () => {
    const { system } = await setupWith({ files: { [configPath]: configDone } })

    expect(system.calls).toContain('chezmoi apply --no-tty')
  })
})

describe('Fish in shells list', () => {
  test("appends fish's path with sudo when it's missing", async () => {
    const { system } = await setupWith({ files: { '/etc/shells': '/bin/zsh\n' } })

    expect(system.calls).toContainEqual(
      expect.stringMatching(/^sudo sh -c .* sh \/opt\/homebrew\/bin\/fish \/etc\/shells$/),
    )
  })

  test('is skipped when fish is already listed', async () => {
    const { system, skipped } = await setupWith({
      files: { '/etc/shells': '/bin/zsh\n/opt/homebrew/bin/fish\n' },
    })

    expect(skipped).toContain('Fish in shells list')
    expect(system.calls.some((call) => call.startsWith('sudo'))).toBe(false)
  })
})

describe('on a fake home, with real chezmoi', () => {
  test('setup on an empty home leaves chezmoi config and Dotfiles done', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'setup-home-')))
    const shells = join(home, 'shells-list')
    writeFileSync(shells, '/bin/zsh\n/opt/homebrew/bin/fish\n')
    const fakeHomeOptions = {
      home,
      source: resolve(import.meta.dirname, '../../..'),
      shells,
      fish: '/opt/homebrew/bin/fish',
    }
    const run = createRun({
      labels: setupSteps,
      reporter: () => {},
      logFile: join(home, 'run.log'),
      system: macSystem,
    })

    await setup(run, macSystem, fakeHomeOptions)

    expect(run.result()).toEqual({ ok: true })
    expect(checkChezmoiConfig(macSystem, fakeHomeOptions).state).toBe('done')
    expect((await checkDotfiles(macSystem, fakeHomeOptions)).state).toBe('done')
  })
})
