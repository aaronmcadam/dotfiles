// `azdot check` against fake home folders in temporary directories. The tests
// check each step's state and the key fact in its detail, not the wording, so
// the report can change without breaking them. Needs `chezmoi` on the PATH.
// `--only home` keeps the system-wide checks, which read the system, out of it.
import {
  mkdirSync,
  mkdtempDisposableSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  copyFileSync,
  appendFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { x } from 'tinyexec'
import { describe, expect, test } from 'vitest'

const cli = resolve(import.meta.dirname, 'cli.ts')
const repo = resolve(import.meta.dirname, '../../..')
const fish = '/opt/homebrew/bin/fish'

type Result = { step: string; state: string; detail: string }

async function check(
  home: string,
  options: { shells?: string[]; loginShell?: string; source?: string } = {},
) {
  const shells = join(home, 'shells-list')
  writeFileSync(shells, (options.shells ?? ['/bin/zsh']).join('\n') + '\n')
  const args = [
    cli,
    'check',
    '--json',
    '--only',
    'home',
    '--home',
    home,
    '--shells',
    shells,
    '--login-shell',
    options.loginShell ?? '/bin/zsh',
  ]
  if (options.source !== undefined) {
    args.push('--source', options.source)
  }
  const run = await x('node', args)
  const results = JSON.parse(run.stdout) as Result[]
  const step = (name: string) => {
    const found = results.find((r) => r.step === name)
    if (found === undefined) {
      throw new Error(`no result for ${name}: ${run.stdout}${run.stderr}`)
    }
    return found
  }
  return { exitCode: run.exitCode, results, step }
}

function writeChezmoiConfig(home: string, lines: string) {
  mkdirSync(join(home, '.config/chezmoi'), { recursive: true })
  writeFileSync(join(home, '.config/chezmoi/chezmoi.toml'), lines)
}

// A home as the cutover leaves it: chezmoi config, every file applied, an SSH key.
async function setUp(home: string) {
  writeChezmoiConfig(home, `sourceDir = "${repo}"\nmode = "symlink"\n`)
  const apply = await x('chezmoi', ['apply', '--force'], {
    nodeOptions: { env: { ...process.env, HOME: home } },
  })
  if (apply.exitCode !== 0) {
    throw new Error(`chezmoi apply failed: ${apply.stderr}`)
  }
  writeFileSync(join(home, '.ssh/id_ed25519'), 'fake key')
}

describe('an empty home', () => {
  test('reports every step as not done, and skips the dotfiles without a chezmoi config', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)

    const { exitCode, step } = await check(home)

    expect(step('chezmoi config').state).toBe('missing')
    expect(step('Dotfiles').state).toBe('skipped')
    expect(step('SSH key').state).toBe('missing')
    expect(step('Fish in shells list').state).toBe('missing')
    expect(step('Login shell').state).toBe('drifted')
    expect(exitCode).toBe(1)
  })
})

describe('a set-up home', () => {
  test('reports every step as done and exits 0', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    await setUp(home)

    const { exitCode, results } = await check(home, {
      shells: ['/bin/zsh', fish],
      loginShell: fish,
    })

    expect(results.map((r) => [r.step, r.state])).toEqual([
      ['chezmoi config', 'done'],
      ['Dotfiles', 'done'],
      ['SSH key', 'done'],
      ['Fish in shells list', 'done'],
      ['Login shell', 'done'],
    ])
    expect(exitCode).toBe(0)
  })
})

describe('drift', () => {
  test('a link replaced by a real file (as an installer does) is reported by name', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    await setUp(home)
    const file = join(home, '.config/starship.toml')
    const target = readlinkSync(file)
    rmSync(file)
    copyFileSync(target, file)
    appendFileSync(file, '# an installer was here\n')

    const { step } = await check(home, { shells: [fish], loginShell: fish })

    expect(step('Dotfiles').state).toBe('drifted')
    expect(step('Dotfiles').detail).toContain('.config/starship.toml')
  })

  test('~/.ssh as a link to a folder (as stow made it) is reported by the SSH key and dotfiles steps', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    await setUp(home)
    renameSync(join(home, '.ssh'), join(home, 'ssh-elsewhere'))
    symlinkSync(join(home, 'ssh-elsewhere'), join(home, '.ssh'))

    const { step } = await check(home, { shells: [fish], loginShell: fish })

    expect(step('SSH key').state).toBe('drifted')
    expect(step('SSH key').detail).toContain('is a link')
    expect(step('Dotfiles').state).toBe('drifted')
    expect(step('Dotfiles').detail).toContain('.ssh')
  })
})

describe('chezmoi config', () => {
  test('a sourceDir pointing elsewhere is drift, and the dotfiles are not checked', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    writeChezmoiConfig(home, `sourceDir = "/somewhere/else"\nmode = "symlink"\n`)

    const { step } = await check(home)

    expect(step('chezmoi config').state).toBe('drifted')
    expect(step('chezmoi config').detail).toContain('sourceDir')
    expect(step('Dotfiles').state).toBe('skipped')
  })

  test('copy mode instead of symlink mode is drift', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    writeChezmoiConfig(home, `sourceDir = "${repo}"\n`)

    const { step } = await check(home)

    expect(step('chezmoi config').state).toBe('drifted')
    expect(step('chezmoi config').detail).toContain('mode')
  })

  test('a sourceDir starting with ~ is read against the home folder', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)
    writeChezmoiConfig(home, `sourceDir = "~/dotfiles"\nmode = "symlink"\n`)

    const { step } = await check(home, { source: join(home, 'dotfiles') })

    expect(step('chezmoi config').state).toBe('done')
  })
})

describe('shells', () => {
  test('fish in the shells list and as the login shell are done', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)

    const { step } = await check(home, { shells: ['/bin/zsh', fish], loginShell: fish })

    expect(step('Fish in shells list').state).toBe('done')
    expect(step('Login shell').state).toBe('done')
  })

  test('another login shell is drift, naming the one found', async () => {
    using tmp = mkdtempDisposableSync(join(tmpdir(), 'setup-test-'))
    const home = realpathSync(tmp.path)

    const { step } = await check(home, { loginShell: '/bin/bash' })

    expect(step('Login shell').state).toBe('drifted')
    expect(step('Login shell').detail).toContain('/bin/bash')
  })
})

describe('options', () => {
  // Rejected while parsing, before any check reads the system.
  test('--only rejects a group that does not exist, and names the choices', async () => {
    const run = await x('node', [cli, 'check', '--only', 'everything'])

    expect(run.exitCode).toBe(1)
    expect(run.stderr).toContain('Allowed choices are home, system')
  })
})
