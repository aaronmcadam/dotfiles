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
  'agent-browser Chrome',
  'Fisher plugins',
  'Fish in shells list',
  'dnsmasq',
  'Login shell',
  'GitHub SSH key',
]

const brew = '/opt/homebrew/bin/brew'
const mise = '/opt/homebrew/bin/mise'
const bob = '/opt/homebrew/bin/bob'
// Fisher's install script, from its README.
const fisherScript =
  'https://raw.githubusercontent.com/jorgebucaran/fisher/main/functions/fisher.fish'
const gh = '/opt/homebrew/bin/gh'
// Public: GitHub lists anyone's SSH keys here, no login needed.
const githubKeysUrl = 'https://github.com/aaronmcadam.keys'
const dnsmasqConf = '/opt/homebrew/etc/dnsmasq.conf'
const dnsmasqLine = 'address=/.test/127.0.0.1'
const testResolver = '/etc/resolver/test'

export async function setup(run: Run, system: System, options: SetupOptions): Promise<void> {
  const askpassDir = join(options.home, '.local/state/dotfiles-setup/askpass')
  const sudoEnv = { SUDO_ASKPASS: join(askpassDir, 'askpass') }
  try {
    await askForPassword(run, system, askpassDir, sudoEnv)
    await setupAfterPassword(run, system, options, sudoEnv)
  } finally {
    // However setup ends: the password goes, and sudo forgets it.
    system.remove(askpassDir)
    await system.exec('sudo', ['-k'], { onLine: () => {} })
  }
}

// Asks once, up front (Aaron, 2026-12-07: always ask), and keeps the password
// behind SUDO_ASKPASS for the rest of the run, as Strap does: `sudo -A` reads
// it from the script, so it works even when something clears sudo's cached
// password, as `brew bundle`'s cask upgrades did (lessons report, 2026-12-08).
async function askForPassword(
  run: Run,
  system: System,
  askpassDir: string,
  sudoEnv: { SUDO_ASKPASS: string },
) {
  // A crashed run can leave the script behind.
  system.remove(askpassDir)
  await run.step('Password', async ({ exec }) => {
    for (let attempt = 1; ; attempt++) {
      const password = await system.askSecret('Password (for sudo): ')
      system.write(sudoEnv.SUDO_ASKPASS, askpassScript(password), { mode: 0o700 })
      try {
        await exec('sudo', ['-A', '-v'], { env: sudoEnv })
        return
      } catch (error) {
        if (attempt === 3) {
          throw error
        }
        run.log('Password: sudo -A -v failed, asking again')
      }
    }
  })
}

// A script that prints the password, in single quotes so the shell reads it
// as it is.
function askpassScript(password: string) {
  return `#!/bin/sh\nprintf '%s\\n' '${password.replaceAll("'", "'\\''")}'\n`
}

async function setupAfterPassword(
  run: Run,
  system: System,
  options: SetupOptions,
  sudoEnv: { SUDO_ASKPASS: string },
) {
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

  // Installs what's missing (chezmoi, mise, fish and the rest); skips what's
  // installed. With SUDO_ASKPASS, Homebrew runs sudo -A, so a cask never asks.
  // --no-upgrade (Aaron, 2026-12-08): setup installs, it doesn't upgrade. By
  // default brew bundle also upgrades everything outdated: at the cutover that
  // was 155 packages and ~35 minutes, in silence while downloading, with an
  // app's own admin dialog (Docker's) stopping the run halfway. Upgrades are
  // `brew upgrade`, when Aaron chooses; on a fresh Mac nothing is outdated, so
  // nothing is lost there.
  await run.step('Brewfile', async ({ exec }) => {
    await exec(brew, ['bundle', '--no-upgrade', '--file', join(source, 'brew/Brewfile')], {
      env: sudoEnv,
    })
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

  // agent-browser (a mise tool, from npm) drives a Chrome for Testing it
  // downloads itself; `install` skips it when the newest is already there.
  // Through mise, since mise isn't on setup's PATH.
  await run.step('agent-browser Chrome', async ({ exec }) => {
    await exec(mise, ['-C', home, 'exec', '--', 'agent-browser', 'install'])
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
    await exec('sudo', ['-A', 'sh', '-c', 'printf "%s\\n" "$1" >> "$2"', 'sh', fish, shells], {
      env: sudoEnv,
    })
  })

  // .test names resolve to this Mac. Adds what's missing, then restarts
  // dnsmasq so a changed config takes effect. Root: it listens on port 53.
  // Skipped when demo.test already resolves, which needs both the resolver
  // file and a running dnsmasq with the .test line: each restart as root
  // re-takes root ownership of dnsmasq's Homebrew paths, and says so.
  await run.step('dnsmasq', async ({ exec }) => {
    if (await system.resolves('demo.test')) {
      return 'already done'
    }
    const conf = system.read(dnsmasqConf) ?? ''
    if (!conf.includes(dnsmasqLine)) {
      const separator = conf === '' || conf.endsWith('\n') ? '' : '\n'
      system.write(dnsmasqConf, `${conf}${separator}${dnsmasqLine}\n`)
    }
    if (!system.exists(testResolver)) {
      await exec(
        'sudo',
        [
          '-A',
          'sh',
          '-c',
          'mkdir -p /etc/resolver && printf "nameserver 127.0.0.1\\n" > "$1"',
          'sh',
          testResolver,
        ],
        { env: sudoEnv },
      )
    }
    await exec('sudo', ['-A', brew, 'services', 'restart', 'dnsmasq'], { env: sudoEnv })
  })

  // Last: needs fish installed and in the shells list. sudo, so the password
  // from the askpass script is used; plain chsh would ask again. Safe to repeat.
  await run.step('Login shell', async ({ exec }) => {
    await exec('sudo', ['-A', 'chsh', '-s', fish, basename(home)], { env: sudoEnv })
  })

  // Last, because it may open the browser to log in to GitHub, and by then
  // nothing else is left to wait for. `.gitconfig` sends GitHub over SSH, so git
  // can't reach GitHub until this Mac's key is there. Skipped when GitHub's
  // public key list already has it. gh needs the admin:public_key permission to
  // add a key: a fresh login asks for it, an existing one is refreshed with it.
  await run.step('GitHub SSH key', async ({ exec }) => {
    const pubKey = join(home, '.ssh/id_ed25519.pub')
    if (await githubHasKey(system, system.read(pubKey))) {
      return 'already done'
    }
    const status = await system.run(gh, ['auth', 'status', '--hostname', 'github.com'])
    if (status.exitCode === 0) {
      // With git_protocol https, refresh asks to set git up with gh's
      // credentials, which would write to ~/.gitconfig, a link into this repo.
      // ssh matches .gitconfig's insteadOf anyway.
      await exec(gh, ['config', 'set', 'git_protocol', 'ssh', '--host', 'github.com'])
      await exec(
        gh,
        ['auth', 'refresh', '--hostname', 'github.com', '--scopes', 'admin:public_key'],
        {
          interactive: true,
        },
      )
    } else {
      await exec(
        gh,
        [
          'auth',
          'login',
          '--hostname',
          'github.com',
          '--git-protocol',
          'ssh',
          '--web',
          '--skip-ssh-key',
          '--scopes',
          'admin:public_key',
        ],
        { interactive: true },
      )
    }
    const name = (await system.run('scutil', ['--get', 'ComputerName'])).stdout.trim()
    await exec(gh, ['ssh-key', 'add', pubKey, '--title', name])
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

// Whether GitHub's public key list has this public key (the text of a .pub
// file: type, key, comment). Compares the key part only.
async function githubHasKey(system: System, pubKey: string | undefined) {
  const key = pubKey?.trim().split(/\s+/)[1]
  if (key === undefined) {
    return false
  }
  const listed = await system.run('curl', ['-fsSL', githubKeysUrl])
  return (
    listed.exitCode === 0 && listed.stdout.split('\n').some((line) => line.split(/\s+/)[1] === key)
  )
}
