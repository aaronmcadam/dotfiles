// The smoke script's logic, with the fake adapter. The real run reads this Mac
// and waits for the cutover.
import { describe, expect, test } from 'vitest'
import { fakeMachine, type FakeAnswers } from './fake-machine.ts'
import { shapes } from './shapes.ts'

const home = '/Users/someone'
const source = '/Users/someone/dotfiles'
const pnpm = `${home}/Library/pnpm/bin/pnpm`

const commands = {
  xcode: 'xcode-select -p',
  bundle: `/opt/homebrew/bin/brew bundle check --file ${source}/brew/Brewfile`,
  mise: '/opt/homebrew/bin/mise ls --global --missing',
  fisher: '/opt/homebrew/bin/fish -c fisher list',
  verifyDeps: `${pnpm} --dir ${source} --config.verify-deps-before-run=error run verify-deps`,
  chezmoi: 'chezmoi status',
  dscl: `dscl . -read ${home} UserShell`,
}

// Every tool answering in the shape the checks expect.
function expected(): FakeAnswers {
  return {
    runs: {
      [commands.xcode]: { stdout: '/Library/Developer/CommandLineTools\n' },
      [commands.bundle]: { stdout: "The Brewfile's dependencies are satisfied.\n" },
      [commands.mise]: { stdout: 'node  26.13.0  ~/.config/mise/config.toml  26.13.0\n' },
      [commands.fisher]: { stdout: 'jorgebucaran/fisher\njhillyerd/plugin-git\n' },
      [commands.verifyDeps]: { stdout: 'node_modules matches the lockfile\n' },
      [commands.chezmoi]: { stdout: ' M .config/starship.toml\nA  .config/mise/config.toml\n' },
      [commands.dscl]: { stdout: 'UserShell: /opt/homebrew/bin/fish\n' },
    },
  }
}

async function run(answers: FakeAnswers) {
  const results = await shapes(fakeMachine(answers), { home, source })
  const tool = (name: string) => {
    const found = results.find((r) => r.tool === name)
    if (found === undefined) {
      throw new Error(`no result for ${name}: ${JSON.stringify(results)}`)
    }
    return found
  }
  return { results, tool }
}

describe('every tool answers as expected', () => {
  test('every shape is ok', async () => {
    const { results } = await run(expected())

    expect(results.map((r) => [r.tool, r.state])).toEqual([
      ['xcode-select', 'ok'],
      ['brew bundle check', 'ok'],
      ['mise ls', 'ok'],
      ['fisher list', 'ok'],
      ['pnpm verify-deps', 'ok'],
      ['chezmoi status', 'ok'],
      ['dscl', 'ok'],
    ])
  })

  test("brew bundle's failure message is an expected shape too", async () => {
    const answers = expected()
    answers.runs![commands.bundle] = {
      exitCode: 1,
      stdout: "brew bundle can't satisfy your Brewfile's dependencies.\n",
    }

    const { tool } = await run(answers)

    expect(tool('brew bundle check').state).toBe('ok')
  })

  test("pnpm's out-of-date message is an expected shape too", async () => {
    const answers = expected()
    answers.runs![commands.verifyDeps] = {
      exitCode: 1,
      stderr: 'the installed dependencies are not up to date with the lockfile\n',
    }

    const { tool } = await run(answers)

    expect(tool('pnpm verify-deps').state).toBe('ok')
  })
})

describe('unexpected output is reported with what the tool printed', () => {
  test('brew bundle check printing an unknown message', async () => {
    const answers = expected()
    answers.runs![commands.bundle] = { exitCode: 0, stdout: 'All good!\n' }

    const { tool } = await run(answers)

    expect(tool('brew bundle check').state).toBe('unexpected')
    expect(tool('brew bundle check').detail).toContain('All good!')
  })

  test('a mise line without a version column', async () => {
    const answers = expected()
    answers.runs![commands.mise] = { stdout: 'node\n' }

    const { tool } = await run(answers)

    expect(tool('mise ls').state).toBe('unexpected')
    expect(tool('mise ls').detail).toContain('node')
  })

  test('a chezmoi status line without the two status columns', async () => {
    const answers = expected()
    answers.runs![commands.chezmoi] = { stdout: 'modified: .config/starship.toml\n' }

    const { tool } = await run(answers)

    expect(tool('chezmoi status').state).toBe('unexpected')
  })

  test('dscl output without the UserShell label', async () => {
    const answers = expected()
    answers.runs![commands.dscl] = { stdout: '/opt/homebrew/bin/fish\n' }

    const { tool } = await run(answers)

    expect(tool('dscl').state).toBe('unexpected')
  })

  test('a fisher list line that is not owner/repo or a path', async () => {
    const answers = expected()
    answers.runs![commands.fisher] = { stdout: 'Installed plugins:\njorgebucaran/fisher\n' }

    const { tool } = await run(answers)

    expect(tool('fisher list').state).toBe('unexpected')
    expect(tool('fisher list').detail).toContain('Installed plugins:')
  })
})

describe('a tool that is not installed', () => {
  test('is reported as not installed, not as an unexpected shape', async () => {
    const answers = expected()
    delete answers.runs![commands.mise]

    const { tool } = await run(answers)

    expect(tool('mise ls').state).toBe('not installed')
  })
})
