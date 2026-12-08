// The checks: each answers "is this step done?" through the System port and
// changes nothing.
import { join, resolve } from 'node:path'
import type { System } from './system.ts'

export type State = 'done' | 'missing' | 'drifted' | 'skipped'
export type Result = { step: string; state: State; detail: string }

export type CheckOptions = {
  home: string
  source: string
  shells: string
  fish: string
  loginShell?: string
}

export async function check(system: System, options: CheckOptions): Promise<Result[]> {
  const chezmoiConfig = checkChezmoiConfig(system, options)
  return [
    chezmoiConfig,
    chezmoiConfig.state === 'done'
      ? await checkDotfiles(system, options)
      : { step: 'Dotfiles', state: 'skipped', detail: 'needs the chezmoi config' },
    checkSshKey(system, options),
    checkShellsList(system, options),
    await checkLoginShell(system, options),
  ]
}

export function chezmoiConfigPath(home: string) {
  return join(home, '.config/chezmoi/chezmoi.toml')
}

export function checkChezmoiConfig(
  system: System,
  { home, source }: Pick<CheckOptions, 'home' | 'source'>,
): Result {
  const configPath = chezmoiConfigPath(home)
  const config = system.read(configPath)
  if (config === undefined) {
    return { step: 'chezmoi config', state: 'missing', detail: `no ${configPath}` }
  }
  const sourceDir = config.match(/^\s*sourceDir\s*=\s*"([^"]*)"/m)?.[1]
  const mode = config.match(/^\s*mode\s*=\s*"([^"]*)"/m)?.[1]
  const problems: string[] = []
  if (sourceDir === undefined || resolve(sourceDir.replace(/^~/, home)) !== source) {
    problems.push(`sourceDir is ${sourceDir ?? 'not set'}, expected ${source}`)
  }
  if (mode !== 'symlink') {
    problems.push(`mode is ${mode ?? 'not set'}, expected "symlink"`)
  }
  return problems.length === 0
    ? { step: 'chezmoi config', state: 'done', detail: `points at ${source}, symlink mode` }
    : { step: 'chezmoi config', state: 'drifted', detail: problems.join('; ') }
}

// chezmoi status, run as if `home` were the home folder. Needs the chezmoi config.
export async function checkDotfiles(
  system: System,
  { home }: Pick<CheckOptions, 'home'>,
): Promise<Result> {
  const status = await system.run('chezmoi', ['status'], { env: { HOME: home } })
  if (status.exitCode !== 0) {
    return {
      step: 'Dotfiles',
      state: 'drifted',
      detail: `chezmoi status failed: ${status.stderr.trim()}`,
    }
  }
  const lines = status.stdout.split('\n').filter(Boolean)
  return lines.length === 0
    ? { step: 'Dotfiles', state: 'done', detail: 'chezmoi status is empty' }
    : {
        step: 'Dotfiles',
        state: 'drifted',
        detail: `${lines.length} differ from the repo: ${lines
          .slice(0, 3)
          .map((l) => l.slice(3))
          .join(', ')}${lines.length > 3 ? ', …' : ''}`,
      }
}

// SSH key, in a real ~/.ssh (stow once made it a link into the repo)
export function checkSshKey(system: System, { home }: Pick<CheckOptions, 'home'>): Result {
  const sshDir = join(home, '.ssh')
  const key = join(sshDir, 'id_ed25519')
  if (system.isLink(sshDir)) {
    return { step: 'SSH key', state: 'drifted', detail: `${sshDir} is a link, not a folder` }
  }
  if (!system.exists(key)) {
    return { step: 'SSH key', state: 'missing', detail: `no ${key}` }
  }
  return { step: 'SSH key', state: 'done', detail: key }
}

export function checkShellsList(
  system: System,
  { shells, fish }: Pick<CheckOptions, 'shells' | 'fish'>,
): Result {
  const listed = (system.read(shells) ?? '').split('\n').map((l) => l.trim())
  return listed.includes(fish)
    ? { step: 'Fish in shells list', state: 'done', detail: `${shells} lists ${fish}` }
    : { step: 'Fish in shells list', state: 'missing', detail: `${shells} doesn't list ${fish}` }
}

export async function checkLoginShell(
  system: System,
  { home, fish, loginShell }: Pick<CheckOptions, 'home' | 'fish' | 'loginShell'>,
): Promise<Result> {
  let shell = loginShell
  if (shell === undefined) {
    const dscl = await system.run('dscl', ['.', '-read', home, 'UserShell'])
    shell = dscl.stdout.replace('UserShell:', '').trim()
  }
  return shell === fish
    ? { step: 'Login shell', state: 'done', detail: shell }
    : { step: 'Login shell', state: 'drifted', detail: `${shell}, expected ${fish}` }
}

export type SystemCheckOptions = {
  home: string
  source: string
}

// System-wide steps. Tools are called by Homebrew's full path, so the checks
// don't depend on the PATH of whoever runs them.
export async function systemChecks(system: System, options: SystemCheckOptions): Promise<Result[]> {
  const { home, source } = options
  const brew = '/opt/homebrew/bin/brew'
  const mise = '/opt/homebrew/bin/mise'
  const fish = '/opt/homebrew/bin/fish'
  const pnpm = join(home, 'Library/pnpm/bin/pnpm')
  const results: Result[] = []
  const output = (r: { stdout: string; stderr: string }) => (r.stdout + r.stderr).trim()

  // Command Line Tools
  const xcode = await system.run('xcode-select', ['-p'])
  results.push(
    xcode.exitCode === 0
      ? { step: 'Command Line Tools', state: 'done', detail: xcode.stdout.trim() }
      : {
          step: 'Command Line Tools',
          state: 'missing',
          detail: output(xcode) || 'xcode-select -p failed',
        },
  )

  // Homebrew
  const hasBrew = system.exists(brew)
  results.push(
    hasBrew
      ? { step: 'Homebrew', state: 'done', detail: brew }
      : { step: 'Homebrew', state: 'missing', detail: `no ${brew}` },
  )

  // Brewfile
  if (!hasBrew) {
    results.push({ step: 'Brewfile', state: 'skipped', detail: 'needs Homebrew' })
  } else {
    results.push(await checkBrewfile(system, { source, brew }))
  }

  // Neovim: bob's nvim, where main.fish puts it on PATH. Which release isn't
  // checked: knowing the latest stable would mean asking the network.
  const nvim = join(home, 'Library/Application Support/bob/nvim-bin/nvim')
  results.push(
    system.exists(nvim)
      ? { step: 'Neovim', state: 'done', detail: nvim }
      : { step: 'Neovim', state: 'missing', detail: `no ${nvim}` },
  )

  // mise tools
  if (!system.exists(mise)) {
    results.push({ step: 'mise tools', state: 'skipped', detail: 'needs mise (Brewfile)' })
  } else {
    results.push(await checkMiseTools(system, { mise }))
  }

  // agent-browser Chrome: a Chrome for Testing that `agent-browser install`
  // downloaded. Which version isn't checked: that would mean the network.
  const browsers = join(home, '.agent-browser/browsers')
  const chromes = system.list(browsers).filter((name) => name.startsWith('chrome-'))
  results.push(
    chromes.length > 0
      ? { step: 'agent-browser Chrome', state: 'done', detail: chromes.join(', ') }
      : { step: 'agent-browser Chrome', state: 'missing', detail: `no chrome-* in ${browsers}` },
  )

  // Fisher plugins
  if (!system.exists(fish)) {
    results.push({ step: 'Fisher plugins', state: 'skipped', detail: 'needs fish (Brewfile)' })
  } else {
    const lines = (text: string) =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '' && !l.startsWith('#'))
    const wanted = lines(system.read(join(source, 'home/dot_config/fish/fish_plugins')) ?? '')
    const list = await system.run(fish, ['-c', 'fisher list'])
    const installed = list.exitCode === 0 ? lines(list.stdout) : []
    const notInstalled = wanted.filter((p) => !installed.includes(p))
    const extra = installed.filter((p) => !wanted.includes(p))
    results.push(
      notInstalled.length > 0
        ? {
            step: 'Fisher plugins',
            state: 'missing',
            detail: `not installed: ${notInstalled.join(', ')}${extra.length > 0 ? `; not in fish_plugins: ${extra.join(', ')}` : ''}`,
          }
        : extra.length > 0
          ? {
              step: 'Fisher plugins',
              state: 'drifted',
              detail: `not in fish_plugins: ${extra.join(', ')}`,
            }
          : {
              step: 'Fisher plugins',
              state: 'done',
              detail: `${wanted.length} plugins, as in fish_plugins`,
            },
    )
  }

  // pnpm, and its PATH block in fish's config.fish
  const hasPnpm = system.exists(pnpm)
  const configFish = join(home, '.config/fish/config.fish')
  if (!hasPnpm) {
    results.push({ step: 'pnpm', state: 'missing', detail: `no ${pnpm}` })
  } else if (!(system.read(configFish) ?? '').includes('PNPM_HOME')) {
    results.push({ step: 'pnpm', state: 'drifted', detail: `${configFish} has no PNPM_HOME block` })
  } else {
    results.push({ step: 'pnpm', state: 'done', detail: pnpm })
  }

  // Workspace dependencies: pnpm checks node_modules against the lockfile, installs nothing
  if (!hasPnpm) {
    results.push({ step: 'Workspace dependencies', state: 'skipped', detail: 'needs pnpm' })
  } else {
    const verify = await system.run(pnpm, [
      '--dir',
      source,
      '--config.verify-deps-before-run=error',
      'run',
      'verify-deps',
    ])
    results.push(
      verify.exitCode === 0
        ? {
            step: 'Workspace dependencies',
            state: 'done',
            detail: 'node_modules matches the lockfile',
          }
        : { step: 'Workspace dependencies', state: 'drifted', detail: output(verify) },
    )
  }

  results.push(await checkDnsmasq(system))
  results.push(await checkGithubKey(system, home))

  return results
}

export function brewfilePath(source: string) {
  return join(source, 'brew/Brewfile')
}

// Needs Homebrew.
export async function checkBrewfile(
  system: System,
  { source, brew }: { source: string; brew: string },
): Promise<Result> {
  // --no-upgrade, like the Brewfile step: installed is done, outdated is fine
  // (upgrades are left to `brew upgrade`).
  const bundle = await system.run(brew, [
    'bundle',
    'check',
    '--no-upgrade',
    '--file',
    brewfilePath(source),
  ])
  const detail = (bundle.stdout + bundle.stderr).trim()
  return bundle.exitCode === 0
    ? { step: 'Brewfile', state: 'done', detail }
    : { step: 'Brewfile', state: 'missing', detail }
}

// Needs mise (Brewfile).
export async function checkMiseTools(system: System, { mise }: { mise: string }): Promise<Result> {
  const missing = await system.run(mise, ['ls', '--global', '--missing'])
  const tools = missing.stdout
    .split('\n')
    .filter(Boolean)
    .map((l) => l.trim().split(/\s+/).slice(0, 2).join('@'))
  if (missing.exitCode !== 0) {
    const detail = (missing.stdout + missing.stderr).trim()
    return { step: 'mise tools', state: 'drifted', detail: `mise ls failed: ${detail}` }
  }
  return tools.length === 0
    ? { step: 'mise tools', state: 'done', detail: 'every tool in the global config is installed' }
    : { step: 'mise tools', state: 'missing', detail: `not installed: ${tools.join(', ')}` }
}

export const dnsmasqConf = '/opt/homebrew/etc/dnsmasq.conf'
export const dnsmasqLine = 'address=/.test/127.0.0.1'
export const testResolver = '/etc/resolver/test'

// dnsmasq: .test names resolve to this Mac
export async function checkDnsmasq(system: System): Promise<Result> {
  const problems: string[] = []
  if (!system.exists(testResolver)) {
    problems.push(`no ${testResolver}`)
  }
  if (!(system.read(dnsmasqConf) ?? '').includes(dnsmasqLine)) {
    problems.push(`${dnsmasqConf} has no ${dnsmasqLine}`)
  }
  if (!(await system.resolves('demo.test'))) {
    problems.push("demo.test doesn't resolve")
  }
  return problems.length === 0
    ? { step: 'dnsmasq', state: 'done', detail: '.test names resolve' }
    : {
        step: 'dnsmasq',
        state: problems.length === 3 ? 'missing' : 'drifted',
        detail: problems.join('; '),
      }
}

// GitHub SSH key: GitHub's public key list (no login needed) has this Mac's key.
const githubKeysUrl = 'https://github.com/aaronmcadam.keys'

export async function checkGithubKey(system: System, home: string): Promise<Result> {
  const pubKey = join(home, '.ssh/id_ed25519.pub')
  const key = system.read(pubKey)?.trim().split(/\s+/)[1]
  if (key === undefined) {
    return { step: 'GitHub SSH key', state: 'missing', detail: `no ${pubKey}` }
  }
  const listed = await system.run('curl', ['-fsSL', githubKeysUrl])
  if (listed.exitCode !== 0) {
    return {
      step: 'GitHub SSH key',
      state: 'missing',
      detail: (listed.stdout + listed.stderr).trim() || `couldn't fetch ${githubKeysUrl}`,
    }
  }
  return listed.stdout.split('\n').some((line) => line.split(/\s+/)[1] === key)
    ? { step: 'GitHub SSH key', state: 'done', detail: `listed at ${githubKeysUrl}` }
    : { step: 'GitHub SSH key', state: 'missing', detail: `not listed at ${githubKeysUrl}` }
}
