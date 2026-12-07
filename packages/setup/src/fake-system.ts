// The test adapter: canned answers, keyed by the exact command line. A command
// with no answer behaves as not installed (exit 127).
import type { System, CommandResult } from './system.ts'

export type FakeAnswers = {
  runs?: Record<string, Partial<CommandResult>>
  files?: Record<string, string>
  links?: string[]
  hosts?: string[]
}

export function fakeSystem(answers: FakeAnswers = {}): System & { calls: string[] } {
  const calls: string[] = []
  // Files written during the test join the canned ones.
  const files: Record<string, string> = { ...answers.files }
  return {
    calls,
    async run(command, args) {
      const line = [command, ...args].join(' ')
      calls.push(line)
      const answer = answers.runs?.[line]
      if (answer === undefined) {
        return { exitCode: 127, stdout: '', stderr: `${command}: command not found` }
      }
      return { exitCode: 0, stdout: '', stderr: '', ...answer }
    },
    async exec(command, args, { onLine, interactive }) {
      const result = await this.run(command, args)
      // An interactive command writes to the terminal, not to onLine.
      if (!interactive) {
        for (const line of result.stdout.split('\n').filter(Boolean)) {
          onLine(line)
        }
      }
      return { exitCode: result.exitCode }
    },
    exists: (path) => files[path] !== undefined || (answers.links ?? []).includes(path),
    isLink: (path) => (answers.links ?? []).includes(path),
    read: (path) => files[path],
    write(path, text) {
      files[path] = text
    },
    resolves: async (host) => (answers.hosts ?? []).includes(host),
  }
}
