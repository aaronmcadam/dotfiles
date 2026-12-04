// The logging adapter behind `--debug`: every call to the machine is passed
// through unchanged and logged with what came back.
import { describe, expect, test } from 'vitest'
import { fakeMachine } from './fake-machine.ts'
import { loggingMachine } from './machine.ts'

function logged() {
  const lines: string[] = []
  return { lines, log: (line: string) => lines.push(line) }
}

describe('loggingMachine', () => {
  test('a command is logged with its exit code and output, and its result is passed through', async () => {
    const { lines, log } = logged()
    const machine = loggingMachine(
      fakeMachine({
        runs: { 'brew bundle check': { exitCode: 1, stdout: "brew bundle can't satisfy\n" } },
      }),
      log,
    )

    const result = await machine.run('brew', ['bundle', 'check'])

    expect(result.exitCode).toBe(1)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('brew bundle check')
    expect(lines[0]).toContain('exit 1')
    expect(lines[0]).toContain("brew bundle can't satisfy")
  })

  test('file checks are logged with their answer', async () => {
    const { lines, log } = logged()
    const machine = loggingMachine(
      fakeMachine({ files: { '/opt/homebrew/bin/brew': '', '/etc/shells': '/bin/zsh\n' } }),
      log,
    )

    expect(machine.exists('/opt/homebrew/bin/brew')).toBe(true)
    expect(machine.isLink('/Users/someone/.ssh')).toBe(false)
    expect(machine.read('/etc/shells')).toBe('/bin/zsh\n')
    expect(machine.read('/nowhere')).toBeUndefined()

    expect(lines).toEqual([
      expect.stringMatching(/exists.*\/opt\/homebrew\/bin\/brew.*yes/),
      expect.stringMatching(/link.*\/Users\/someone\/\.ssh.*no/),
      expect.stringMatching(/read.*\/etc\/shells.*1 line/),
      expect.stringMatching(/read.*\/nowhere.*missing/),
    ])
  })

  test('a DNS lookup is logged with its answer', async () => {
    const { lines, log } = logged()
    const machine = loggingMachine(fakeMachine({ hosts: [] }), log)

    expect(await machine.resolves('demo.test')).toBe(false)

    expect(lines).toEqual([expect.stringMatching(/resolves.*demo\.test.*no/)])
  })
})
