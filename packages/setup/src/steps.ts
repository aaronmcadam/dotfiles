// `setup`'s steps, in order: each is its command, as in the old install script.
// A step has an inline guard only where its tool can't skip what's already
// done; `setup check` reports the result separately.
import { basename, join } from 'node:path'
import type { Run } from './run.ts'
import type { System } from './system.ts'

export type SetupOptions = {
  home: string
  source: string
  shells: string
  fish: string
}

// The labels, in order, so the run can list the steps that didn't run.
export const setupSteps = [
  'Password',
  'SSH key',
  'Brewfile',
  'Neovim',
  'chezmoi config',
  'Dotfiles',
  'mise tools',
  'Fisher plugins',
  'Fish in shells list',
  'dnsmasq',
  'Login shell',
]

const brew = '/opt/homebrew/bin/brew'
const mise = '/opt/homebrew/bin/mise'
const bob = '/opt/homebrew/bin/bob'
// Fisher's install script, from its README.
const fisherScript =
  'https://raw.githubusercontent.com/jorgebucaran/fisher/main/functions/fisher.fish'
const dnsmasqConf = '/opt/homebrew/etc/dnsmasq.conf'
const dnsmasqLine = 'address=/.test/127.0.0.1'
const testResolver = '/etc/resolver/test'

export async function setup(run: Run, system: System, options: SetupOptions): Promise<void> {
  // Always asks, once, up front, so the rest of the run can be left alone
  // (Aaron, 2026-12-07: always ask; improve it later if need be).
  await run.step('Password', async ({ exec }) => {
    await exec('sudo', ['-v'], { interactive: true })
  })

  // Keeps sudo's cached password fresh (5 minutes by default) for the rest of
  // the run. -n never prompts. Stopped in `finally`, however setup ends.
  const keepAlive = setInterval(() => {
    void system.exec('sudo', ['-n', '-v'], { onLine: () => {} }).then(({ exitCode }) => {
      // Logged, and the run carries on: the worst case is a later prompt.
      if (exitCode !== 0) {
        run.log(`sudo keep-alive: sudo -n -v exited with ${exitCode}`)
      }
    })
  }, 60_000)
  keepAlive.unref()
  try {
    await setupAfterPassword(run, system, options)
  } finally {
    clearInterval(keepAlive)
  }
}

async function setupAfterPassword(run: Run, system: System, options: SetupOptions) {
  const { home, source, shells, fish } = options

  // Early, so its passphrase is asked right after the password. A linked
  // ~/.ssh (as stow once made it) is left for a person to sort out.
  await run.step('SSH key', async ({ exec }) => {
    const sshDir = join(home, '.ssh')
    if (system.isLink(sshDir)) {
      throw new Error(`${sshDir} is a link, not a folder: move it aside, then run setup again`)
    }
    if (system.exists(join(sshDir, 'id_ed25519'))) {
      return 'already done'
    }
    await exec('mkdir', ['-p', '-m', '700', sshDir])
    await exec('ssh-keygen', ['-t', 'ed25519', '-f', join(sshDir, 'id_ed25519')], {
      interactive: true,
    })
  })

  // Installs chezmoi, mise and fish; skips what's installed.
  await run.step('Brewfile', async ({ exec }) => {
    await exec(brew, ['bundle', '--file', join(source, 'brew/Brewfile')])
  })

  // bob (from the Brewfile) installs Neovim's stable release, if it isn't
  // already, and makes it the one on PATH (main.fish adds bob's nvim-bin).
  await run.step('Neovim', async ({ exec }) => {
    await exec(bob, ['use', 'stable'])
  })

  await homeFolderSteps(run, system, options)

  // After Dotfiles, which links the global config. Run from the home folder,
  // so a project's own mise config is never read. No --yes: a trust prompt
  // fails the step (stdin is closed) instead of being answered silently.
  await run.step('mise tools', async ({ exec }) => {
    await exec(mise, ['-C', home, 'install'])
  })

  // fisher update installs what fish_plugins lists (linked by Dotfiles).
  // Fisher itself is fetched only when it's missing.
  await run.step('Fisher plugins', async ({ exec }) => {
    await exec(
      fish,
      ['-c', `type -q fisher; or curl -sL ${fisherScript} | source; and fisher update`],
      { env: { HOME: home } },
    )
  })

  await run.step('Fish in shells list', async ({ exec }) => {
    if ((system.read(shells) ?? '').split('\n').includes(fish)) {
      return 'already done'
    }
    // Appends fish's path as root. The path and the file are passed as
    // arguments ($1, $2), so neither is ever read as shell code.
    await exec('sudo', ['sh', '-c', 'printf "%s\\n" "$1" >> "$2"', 'sh', fish, shells], {
      interactive: true,
    })
  })

  // .test names resolve to this Mac. Adds what's missing, then restarts
  // dnsmasq so a changed config takes effect. Root: it listens on port 53.
  await run.step('dnsmasq', async ({ exec }) => {
    const conf = system.read(dnsmasqConf) ?? ''
    if (!conf.includes(dnsmasqLine)) {
      const separator = conf === '' || conf.endsWith('\n') ? '' : '\n'
      system.write(dnsmasqConf, `${conf}${separator}${dnsmasqLine}\n`)
    }
    if (!system.exists(testResolver)) {
      await exec(
        'sudo',
        [
          'sh',
          '-c',
          'mkdir -p /etc/resolver && printf "nameserver 127.0.0.1\\n" > "$1"',
          'sh',
          testResolver,
        ],
        { interactive: true },
      )
    }
    await exec('sudo', [brew, 'services', 'restart', 'dnsmasq'], { interactive: true })
  })

  // Last: needs fish installed and in the shells list. sudo, so the cached
  // password is used; plain chsh would ask again. Safe to repeat.
  await run.step('Login shell', async ({ exec }) => {
    await exec('sudo', ['chsh', '-s', fish, basename(home)], { interactive: true })
  })
}

// The steps that touch only the home folder. Its own function so the fake-home
// test can run them, with real chezmoi, and nothing outside that folder.
export async function homeFolderSteps(
  run: Run,
  system: System,
  options: Pick<SetupOptions, 'home' | 'source'>,
) {
  const { home, source } = options
  const configPath = join(home, '.config/chezmoi/chezmoi.toml')

  // An existing config is left alone, even a drifted one: `setup check`
  // reports drift.
  await run.step('chezmoi config', async () => {
    if (system.exists(configPath)) {
      return 'already done'
    }
    system.write(configPath, `sourceDir = "${source}"\nmode = "symlink"\n`)
  })

  // --no-tty, so a file changed since chezmoi last wrote it fails the step
  // instead of prompting.
  await run.step('Dotfiles', async ({ exec }) => {
    await exec('chezmoi', ['apply', '--no-tty'], { env: { HOME: home } })
  })
}
