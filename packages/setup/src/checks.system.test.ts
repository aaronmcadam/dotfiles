// System-wide checks, in-process with the fake adapter: nothing here reads this
// Mac. The fake answers what the real tools print; the smoke script checks
// those answers against the real tools at the cutover.
import { describe, expect, test } from 'vitest'
import { systemChecks } from './checks.ts'
import { fakeSystem, type FakeAnswers } from './fake-system.ts'

const home = '/Users/someone'
const source = '/Users/someone/dotfiles'
const brew = '/opt/homebrew/bin/brew'
const mise = '/opt/homebrew/bin/mise'
const fish = '/opt/homebrew/bin/fish'
const pnpm = `${home}/Library/pnpm/bin/pnpm`
const brewfile = `${source}/brew/Brewfile`
const fishPlugins = `${source}/home/dot_config/fish/fish_plugins`
const dnsmasqConf = '/opt/homebrew/etc/dnsmasq.conf'
const bobNvim = `${home}/Library/Application Support/bob/nvim-bin/nvim`
const agentBrowserChrome = `${home}/.agent-browser/browsers/chrome-158.0.8127.107`

const commands = {
  xcode: 'xcode-select -p',
  bundle: `${brew} bundle check --no-upgrade --file ${brewfile}`,
  mise: `${mise} ls --global --missing`,
  fisher: `${fish} -c fisher list`,
  verifyDeps: `${pnpm} --dir ${source} --config.verify-deps-before-run=error run verify-deps`,
  githubKeys: 'curl -fsSL https://github.com/aaronmcadam.keys',
}

// A Mac where every system-wide step is done.
function setUp(): FakeAnswers {
  return {
    runs: {
      [commands.xcode]: { stdout: '/Library/Developer/CommandLineTools\n' },
      [commands.bundle]: { stdout: "The Brewfile's dependencies are satisfied.\n" },
      [commands.mise]: { stdout: '' },
      [commands.fisher]: { stdout: 'jorgebucaran/fisher\njhillyerd/plugin-git\n' },
      [commands.verifyDeps]: { stdout: 'node_modules matches the lockfile\n' },
      [commands.githubKeys]: {
        stdout: 'ssh-ed25519 AAAAanotherKey\nssh-ed25519 AAAAthisMacsKey\n',
      },
    },
    files: {
      [brew]: '',
      [mise]: '',
      [fish]: '',
      [bobNvim]: '',
      [agentBrowserChrome]: '',
      [pnpm]: '',
      [`${home}/.config/fish/config.fish`]: "set -gx PNPM_HOME '/Users/someone/Library/pnpm'\n",
      [fishPlugins]: 'jorgebucaran/fisher\njhillyerd/plugin-git\n',
      '/etc/resolver/test': 'nameserver 127.0.0.1\n',
      [dnsmasqConf]: 'address=/.test/127.0.0.1\n',
      [`${home}/.ssh/id_ed25519.pub`]: 'ssh-ed25519 AAAAthisMacsKey someone@mac\n',
    },
    hosts: ['demo.test'],
  }
}

async function run(answers: FakeAnswers) {
  const results = await systemChecks(fakeSystem(answers), { home, source })
  const step = (name: string) => {
    const found = results.find((r) => r.step === name)
    if (found === undefined) {
      throw new Error(`no result for ${name}: ${JSON.stringify(results)}`)
    }
    return found
  }
  return { results, step }
}

describe('a set-up Mac', () => {
  test('reports every system-wide step as done', async () => {
    const { results } = await run(setUp())

    expect(results.map((r) => [r.step, r.state])).toEqual([
      ['Command Line Tools', 'done'],
      ['Homebrew', 'done'],
      ['Brewfile', 'done'],
      ['Neovim', 'done'],
      ['mise tools', 'done'],
      ['agent-browser Chrome', 'done'],
      ['Fisher plugins', 'done'],
      ['pnpm', 'done'],
      ['Workspace dependencies', 'done'],
      ['dnsmasq', 'done'],
      ['GitHub SSH key', 'done'],
    ])
  })
})

describe('Neovim', () => {
  test("without bob's nvim, Neovim is missing", async () => {
    const answers = setUp()
    delete answers.files![bobNvim]

    const { step } = await run(answers)

    expect(step('Neovim').state).toBe('missing')
    expect(step('Neovim').detail).toContain(bobNvim)
  })

  test("without a Chrome in agent-browser's browsers folder, agent-browser Chrome is missing", async () => {
    const answers = setUp()
    delete answers.files![agentBrowserChrome]
    answers.files![`${home}/.agent-browser/browsers/.DS_Store`] = ''

    const { step } = await run(answers)

    expect(step('agent-browser Chrome').state).toBe('missing')
  })
})

describe('Command Line Tools, Homebrew, Node', () => {
  test('xcode-select failing means the Command Line Tools are missing', async () => {
    const answers = setUp()
    answers.runs![commands.xcode] = {
      exitCode: 2,
      stderr: 'xcode-select: error: unable to get active developer directory',
    }

    const { step } = await run(answers)

    expect(step('Command Line Tools').state).toBe('missing')
  })

  test('without Homebrew, Homebrew is missing and the steps that need brew are skipped', async () => {
    const answers = setUp()
    delete answers.files![brew]

    const { step } = await run(answers)

    expect(step('Homebrew').state).toBe('missing')
    expect(step('Brewfile').state).toBe('skipped')
    expect(step('Brewfile').detail).toContain('Homebrew')
  })
})

describe('Brewfile', () => {
  test("brew bundle check failing is missing, with brew's message in the detail", async () => {
    const answers = setUp()
    answers.runs![commands.bundle] = {
      exitCode: 1,
      stdout: "brew bundle can't satisfy your Brewfile's dependencies.\n",
    }

    const { step } = await run(answers)

    expect(step('Brewfile').state).toBe('missing')
    expect(step('Brewfile').detail).toContain("can't satisfy")
  })
})

describe('mise tools', () => {
  test('tools mise lists as missing are named', async () => {
    const answers = setUp()
    answers.runs![commands.mise] = {
      stdout:
        'node    26.13.0  ~/.config/mise/config.toml  26.13.0\nruby    3.4.2    ~/.config/mise/config.toml  3.4.2\n',
    }

    const { step } = await run(answers)

    expect(step('mise tools').state).toBe('missing')
    expect(step('mise tools').detail).toContain('node')
    expect(step('mise tools').detail).toContain('ruby')
  })

  test('without mise, the step is skipped', async () => {
    const answers = setUp()
    delete answers.files![mise]

    const { step } = await run(answers)

    expect(step('mise tools').state).toBe('skipped')
    expect(step('mise tools').detail).toContain('mise')
  })
})

describe('Fisher plugins', () => {
  test('a plugin in fish_plugins that Fisher has not installed is missing, by name', async () => {
    const answers = setUp()
    answers.files![fishPlugins] =
      'jorgebucaran/fisher\njhillyerd/plugin-git\nmeaningful-ooo/sponge\n'

    const { step } = await run(answers)

    expect(step('Fisher plugins').state).toBe('missing')
    expect(step('Fisher plugins').detail).toContain('meaningful-ooo/sponge')
  })

  test('a plugin installed but not in fish_plugins is drift, by name', async () => {
    const answers = setUp()
    answers.runs![commands.fisher] = {
      stdout: 'jorgebucaran/fisher\njhillyerd/plugin-git\nsomeone/extra\n',
    }

    const { step } = await run(answers)

    expect(step('Fisher plugins').state).toBe('drifted')
    expect(step('Fisher plugins').detail).toContain('someone/extra')
  })

  test('without fish, the step is skipped', async () => {
    const answers = setUp()
    delete answers.files![fish]

    const { step } = await run(answers)

    expect(step('Fisher plugins').state).toBe('skipped')
  })
})

describe('pnpm and the workspace', () => {
  test('without the pnpm binary, pnpm is missing and the workspace check is skipped', async () => {
    const answers = setUp()
    delete answers.files![pnpm]

    const { step } = await run(answers)

    expect(step('pnpm').state).toBe('missing')
    expect(step('Workspace dependencies').state).toBe('skipped')
  })

  test('the binary without its PATH block in config.fish is drift', async () => {
    const answers = setUp()
    answers.files![`${home}/.config/fish/config.fish`] = '# nothing here\n'

    const { step } = await run(answers)

    expect(step('pnpm').state).toBe('drifted')
    expect(step('pnpm').detail).toContain('PNPM_HOME')
  })

  test("node_modules out of date with the lockfile is drift, with pnpm's message", async () => {
    const answers = setUp()
    answers.runs![commands.verifyDeps] = {
      exitCode: 1,
      stderr: 'the installed dependencies are not up to date with the lockfile',
    }

    const { step } = await run(answers)

    expect(step('Workspace dependencies').state).toBe('drifted')
    expect(step('Workspace dependencies').detail).toContain('not up to date')
  })
})

describe('dnsmasq', () => {
  test('a missing piece is named and the step is drift', async () => {
    const answers = setUp()
    answers.hosts = []

    const { step } = await run(answers)

    expect(step('dnsmasq').state).toBe('drifted')
    expect(step('dnsmasq').detail).toContain('demo.test')
  })

  test('with none of the pieces, dnsmasq is missing', async () => {
    const answers = setUp()
    delete answers.files!['/etc/resolver/test']
    delete answers.files![dnsmasqConf]
    answers.hosts = []

    const { step } = await run(answers)

    expect(step('dnsmasq').state).toBe('missing')
  })
})

describe('GitHub SSH key', () => {
  test("missing when GitHub's key list doesn't have this Mac's key", async () => {
    const answers = setUp()
    answers.runs![commands.githubKeys] = { stdout: 'ssh-ed25519 AAAAanotherKey\n' }

    const { step } = await run(answers)

    expect(step('GitHub SSH key').state).toBe('missing')
    expect(step('GitHub SSH key').detail).toContain('github.com/aaronmcadam.keys')
  })
})
