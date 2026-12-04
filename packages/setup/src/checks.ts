// The checks: each answers "is this step done?" through the Machine port and
// changes nothing.
import { join, resolve } from 'node:path'
import type { Machine } from './machine.ts'

export type State = 'done' | 'missing' | 'drifted' | 'skipped'
export type Result = { step: string; state: State; detail: string }

export type CheckOptions = {
  home: string
  source: string
  shells: string
  fish: string
  loginShell?: string
}

export async function check(machine: Machine, options: CheckOptions): Promise<Result[]> {
  const { home, source, fish } = options
  const results: Result[] = []

  // chezmoi config
  const configPath = join(home, '.config/chezmoi/chezmoi.toml')
  const config = machine.read(configPath)
  let configOk = false
  if (config === undefined) {
    results.push({ step: 'chezmoi config', state: 'missing', detail: `no ${configPath}` })
  } else {
    const sourceDir = config.match(/^\s*sourceDir\s*=\s*"([^"]*)"/m)?.[1]
    const mode = config.match(/^\s*mode\s*=\s*"([^"]*)"/m)?.[1]
    const problems: string[] = []
    if (sourceDir === undefined || resolve(sourceDir.replace(/^~/, home)) !== source) {
      problems.push(`sourceDir is ${sourceDir ?? 'not set'}, expected ${source}`)
    }
    if (mode !== 'symlink') {
      problems.push(`mode is ${mode ?? 'not set'}, expected "symlink"`)
    }
    configOk = problems.length === 0
    results.push({
      step: 'chezmoi config',
      state: configOk ? 'done' : 'drifted',
      detail: configOk ? `points at ${source}, symlink mode` : problems.join('; '),
    })
  }

  // Dotfiles: chezmoi status, run as if `home` were the home folder
  if (!configOk) {
    results.push({ step: 'Dotfiles', state: 'skipped', detail: 'needs the chezmoi config' })
  } else {
    const status = await machine.run('chezmoi', ['status'], { env: { HOME: home } })
    if (status.exitCode !== 0) {
      results.push({
        step: 'Dotfiles',
        state: 'drifted',
        detail: `chezmoi status failed: ${status.stderr.trim()}`,
      })
    } else {
      const lines = status.stdout.split('\n').filter(Boolean)
      results.push(
        lines.length === 0
          ? { step: 'Dotfiles', state: 'done', detail: 'chezmoi status is empty' }
          : {
              step: 'Dotfiles',
              state: 'drifted',
              detail: `${lines.length} differ from the repo: ${lines
                .slice(0, 3)
                .map((l) => l.slice(3))
                .join(', ')}${lines.length > 3 ? ', …' : ''}`,
            },
      )
    }
  }

  // SSH key, in a real ~/.ssh (stow once made it a link into the repo)
  const sshDir = join(home, '.ssh')
  const key = join(sshDir, 'id_ed25519')
  if (machine.isLink(sshDir)) {
    results.push({ step: 'SSH key', state: 'drifted', detail: `${sshDir} is a link, not a folder` })
  } else if (!machine.exists(key)) {
    results.push({ step: 'SSH key', state: 'missing', detail: `no ${key}` })
  } else {
    results.push({ step: 'SSH key', state: 'done', detail: key })
  }

  // Fish in the shells list
  const shells = (machine.read(options.shells) ?? '').split('\n').map((l) => l.trim())
  results.push(
    shells.includes(fish)
      ? { step: 'Fish in shells list', state: 'done', detail: `${options.shells} lists ${fish}` }
      : {
          step: 'Fish in shells list',
          state: 'missing',
          detail: `${options.shells} doesn't list ${fish}`,
        },
  )

  // Login shell
  let loginShell = options.loginShell
  if (loginShell === undefined) {
    const dscl = await machine.run('dscl', ['.', '-read', home, 'UserShell'])
    loginShell = dscl.stdout.replace('UserShell:', '').trim()
  }
  results.push(
    loginShell === fish
      ? { step: 'Login shell', state: 'done', detail: loginShell }
      : { step: 'Login shell', state: 'drifted', detail: `${loginShell}, expected ${fish}` },
  )

  return results
}

export type MachineCheckOptions = {
  home: string
  source: string
}

// Machine-wide steps. Tools are called by Homebrew's full path, so the checks
// don't depend on the PATH of whoever runs them.
export async function machineChecks(
  machine: Machine,
  options: MachineCheckOptions,
): Promise<Result[]> {
  const { home, source } = options
  const brew = '/opt/homebrew/bin/brew'
  const mise = '/opt/homebrew/bin/mise'
  const fish = '/opt/homebrew/bin/fish'
  const pnpm = join(home, 'Library/pnpm/bin/pnpm')
  const results: Result[] = []
  const output = (r: { stdout: string; stderr: string }) => (r.stdout + r.stderr).trim()

  // Command Line Tools
  const xcode = await machine.run('xcode-select', ['-p'])
  results.push(
    xcode.exitCode === 0
      ? { step: 'Command Line Tools', state: 'done', detail: xcode.stdout.trim() }
      : {
          step: 'Command Line Tools',
          state: 'missing',
          detail: output(xcode) || 'xcode-select -p failed',
        },
  )

  // Homebrew and its Node
  const hasBrew = machine.exists(brew)
  results.push(
    hasBrew
      ? { step: 'Homebrew', state: 'done', detail: brew }
      : { step: 'Homebrew', state: 'missing', detail: `no ${brew}` },
  )
  const node = '/opt/homebrew/bin/node'
  results.push(
    machine.exists(node)
      ? { step: 'Node', state: 'done', detail: node }
      : { step: 'Node', state: 'missing', detail: `no ${node}` },
  )

  // Brewfile
  if (!hasBrew) {
    results.push({ step: 'Brewfile', state: 'skipped', detail: 'needs Homebrew' })
  } else {
    const bundle = await machine.run(brew, [
      'bundle',
      'check',
      '--file',
      join(source, 'brew/Brewfile'),
    ])
    results.push(
      bundle.exitCode === 0
        ? { step: 'Brewfile', state: 'done', detail: output(bundle) }
        : { step: 'Brewfile', state: 'missing', detail: output(bundle) },
    )
  }

  // mise tools
  if (!machine.exists(mise)) {
    results.push({ step: 'mise tools', state: 'skipped', detail: 'needs mise (Brewfile)' })
  } else {
    const missing = await machine.run(mise, ['ls', '--global', '--missing'])
    const tools = missing.stdout
      .split('\n')
      .filter(Boolean)
      .map((l) => l.trim().split(/\s+/).slice(0, 2).join('@'))
    results.push(
      missing.exitCode !== 0
        ? { step: 'mise tools', state: 'drifted', detail: `mise ls failed: ${output(missing)}` }
        : tools.length === 0
          ? {
              step: 'mise tools',
              state: 'done',
              detail: 'every tool in the global config is installed',
            }
          : { step: 'mise tools', state: 'missing', detail: `not installed: ${tools.join(', ')}` },
    )
  }

  // Fisher plugins
  if (!machine.exists(fish)) {
    results.push({ step: 'Fisher plugins', state: 'skipped', detail: 'needs fish (Brewfile)' })
  } else {
    const lines = (text: string) =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '' && !l.startsWith('#'))
    const wanted = lines(machine.read(join(source, 'home/dot_config/fish/fish_plugins')) ?? '')
    const list = await machine.run(fish, ['-c', 'fisher list'])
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
  const hasPnpm = machine.exists(pnpm)
  const configFish = join(home, '.config/fish/config.fish')
  if (!hasPnpm) {
    results.push({ step: 'pnpm', state: 'missing', detail: `no ${pnpm}` })
  } else if (!(machine.read(configFish) ?? '').includes('PNPM_HOME')) {
    results.push({ step: 'pnpm', state: 'drifted', detail: `${configFish} has no PNPM_HOME block` })
  } else {
    results.push({ step: 'pnpm', state: 'done', detail: pnpm })
  }

  // Workspace dependencies: pnpm checks node_modules against the lockfile, installs nothing
  if (!hasPnpm) {
    results.push({ step: 'Workspace dependencies', state: 'skipped', detail: 'needs pnpm' })
  } else {
    const verify = await machine.run(pnpm, [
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

  // dnsmasq: .test names resolve to this Mac
  const problems: string[] = []
  if (!machine.exists('/etc/resolver/test')) {
    problems.push('no /etc/resolver/test')
  }
  const dnsmasqConf = '/opt/homebrew/etc/dnsmasq.conf'
  if (!(machine.read(dnsmasqConf) ?? '').includes('address=/.test/127.0.0.1')) {
    problems.push(`${dnsmasqConf} has no address=/.test/127.0.0.1`)
  }
  if (!(await machine.resolves('demo.test'))) {
    problems.push("demo.test doesn't resolve")
  }
  results.push(
    problems.length === 0
      ? { step: 'dnsmasq', state: 'done', detail: '.test names resolve' }
      : {
          step: 'dnsmasq',
          state: problems.length === 3 ? 'missing' : 'drifted',
          detail: problems.join('; '),
        },
  )

  return results
}
