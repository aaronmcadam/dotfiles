// The logging adapter behind `--debug`: every call to the system is passed
// through unchanged and logged with what came back.
import { existsSync, mkdtempSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { fakeSystem } from './fake-system.ts'
import { dryRunSystem, loggingSystem, macSystem } from './system.ts'

function logged() {
  const lines: string[] = []
  return { lines, log: (line: string) => lines.push(line) }
}

describe('loggingSystem', () => {
  test('a write is logged and passed through, so the file can be read back', () => {
    const { lines, log } = logged()
    const system = loggingSystem(fakeSystem(), log)

    system.write('/home/.config/chezmoi/chezmoi.toml', 'mode = "symlink"\n')

    expect(system.read('/home/.config/chezmoi/chezmoi.toml')).toBe('mode = "symlink"\n')
    expect(lines[0]).toContain('write    /home/.config/chezmoi/chezmoi.toml')
  })

  test('a streamed command is logged with its exit code, and its lines are passed through', async () => {
    const { lines, log } = logged()
    const system = loggingSystem(
      fakeSystem({ runs: { 'brew bundle': { exitCode: 1, stdout: 'Installing fish\n' } } }),
      log,
    )
    const output: string[] = []

    const result = await system.exec('brew', ['bundle'], { onLine: (line) => output.push(line) })

    expect(result.exitCode).toBe(1)
    expect(output).toEqual(['Installing fish'])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('brew bundle')
    expect(lines[0]).toContain('exit 1')
  })

  test('a command is logged with its exit code and output, and its result is passed through', async () => {
    const { lines, log } = logged()
    const system = loggingSystem(
      fakeSystem({
        runs: { 'brew bundle check': { exitCode: 1, stdout: "brew bundle can't satisfy\n" } },
      }),
      log,
    )

    const result = await system.run('brew', ['bundle', 'check'])

    expect(result.exitCode).toBe(1)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('brew bundle check')
    expect(lines[0]).toContain('exit 1')
    expect(lines[0]).toContain("brew bundle can't satisfy")
  })

  test('file checks are logged with their answer', async () => {
    const { lines, log } = logged()
    const system = loggingSystem(
      fakeSystem({ files: { '/opt/homebrew/bin/brew': '', '/etc/shells': '/bin/zsh\n' } }),
      log,
    )

    expect(system.exists('/opt/homebrew/bin/brew')).toBe(true)
    expect(system.isLink('/Users/someone/.ssh')).toBe(false)
    expect(system.read('/etc/shells')).toBe('/bin/zsh\n')
    expect(system.read('/nowhere')).toBeUndefined()
    expect(system.list('/opt/homebrew/bin')).toEqual(['brew'])

    expect(lines).toEqual([
      expect.stringMatching(/exists.*\/opt\/homebrew\/bin\/brew.*yes/),
      expect.stringMatching(/link.*\/Users\/someone\/\.ssh.*no/),
      expect.stringMatching(/read.*\/etc\/shells.*1 line/),
      expect.stringMatching(/read.*\/nowhere.*missing/),
      expect.stringMatching(/list.*\/opt\/homebrew\/bin.*1 name$/),
    ])
  })

  test('a DNS lookup is logged with its answer', async () => {
    const { lines, log } = logged()
    const system = loggingSystem(fakeSystem({ hosts: [] }), log)

    expect(await system.resolves('demo.test')).toBe(false)

    expect(lines).toEqual([expect.stringMatching(/resolves.*demo\.test.*no/)])
  })
})

describe('macSystem.exec', () => {
  test('an interactive command writes to the terminal, not to onLine, and its exit code comes back', async () => {
    const lines: string[] = []

    const result = await macSystem.exec(
      process.execPath,
      ['-e', "console.log('(printed by the interactive exec test)'); process.exit(3)"],
      { onLine: (line) => lines.push(line), interactive: true },
    )

    expect(result.exitCode).toBe(3)
    expect(lines).toEqual([])
  })
  // A command that waits for input would otherwise hang under the spinner,
  // as `chezmoi apply --no-tty` does when a file has changed.
  test(
    'a command that reads input gets none, so it ends instead of waiting',
    { timeout: 3000 },
    async () => {
      const lines: string[] = []

      const result = await macSystem.exec(
        process.execPath,
        [
          '-e',
          "process.stdin.on('data', () => {}); process.stdin.on('end', () => console.log('no input'))",
        ],
        { onLine: (line) => lines.push(line) },
      )

      expect(result.exitCode).toBe(0)
      expect(lines).toEqual(['no input'])
    },
  )
})

describe('dryRunSystem', () => {
  test('a command is printed, not run, and reported as having succeeded', async () => {
    const { lines, log } = logged()
    const inner = fakeSystem()
    const system = dryRunSystem(inner, log)

    const result = await system.exec('brew', ['bundle', '--file', 'Brewfile'], { onLine: () => {} })

    expect(result.exitCode).toBe(0)
    expect(inner.calls).toEqual([])
    expect(lines).toEqual(['would run:   brew bundle --file Brewfile'])
  })

  test('a write is printed, not made', () => {
    const { lines, log } = logged()
    const system = dryRunSystem(fakeSystem(), log)

    system.write('/home/.config/chezmoi/chezmoi.toml', 'mode = "symlink"\n')

    expect(system.read('/home/.config/chezmoi/chezmoi.toml')).toBeUndefined()
    expect(lines).toEqual(['would write: /home/.config/chezmoi/chezmoi.toml'])
  })

  test('reads go through to the system, so steps see its real state', () => {
    const system = dryRunSystem(
      fakeSystem({ files: { '/etc/shells': '/bin/zsh\n' }, links: ['/home/.ssh'] }),
      () => {},
    )

    expect(system.read('/etc/shells')).toBe('/bin/zsh\n')
    expect(system.exists('/etc/shells')).toBe(true)
    expect(system.isLink('/home/.ssh')).toBe(true)
  })
})

describe('the password', () => {
  test('macSystem writes a private file in a private folder, and removes the folder', () => {
    const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'askpass-'))), 'askpass')
    const file = join(dir, 'askpass')

    macSystem.write(file, 'secret', { mode: 0o700 })
    const fileMode = statSync(file).mode & 0o777
    const dirMode = statSync(dir).mode & 0o777
    macSystem.remove(dir)

    expect([fileMode, dirMode]).toEqual([0o700, 0o700])
    expect(existsSync(dir)).toBe(false)
  })

  test('the logging adapter logs the prompt, never the answer', async () => {
    const { lines, log } = logged()
    const system = loggingSystem(fakeSystem({ secrets: ['hunter2'] }), log)

    const answer = await system.askSecret('Password (for sudo): ')

    expect(answer).toBe('hunter2')
    expect(lines).toEqual(['ask      Password (for sudo):'])
  })

  test('a dry run asks nothing and removes nothing', async () => {
    const { lines, log } = logged()
    const inner = fakeSystem({ secrets: ['hunter2'], files: { '/home/askpass/askpass': 'x' } })
    const system = dryRunSystem(inner, log)

    await system.askSecret('Password (for sudo): ')
    system.remove('/home/askpass')

    expect(inner.asked).toEqual([])
    expect(inner.exists('/home/askpass/askpass')).toBe(true)
    expect(lines).toEqual(['would ask:   Password (for sudo):', 'would remove: /home/askpass'])
  })
})
