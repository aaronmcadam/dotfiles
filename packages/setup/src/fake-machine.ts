// The test adapter: canned answers, keyed by the exact command line. A command
// with no answer behaves as not installed (exit 127).
import type { Machine, RunResult } from './machine.ts'

export type FakeAnswers = {
  runs?: Record<string, Partial<RunResult>>
  files?: Record<string, string>
  links?: string[]
  hosts?: string[]
}

export function fakeMachine(answers: FakeAnswers = {}): Machine & { calls: string[] } {
  const calls: string[] = []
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
    exists: (path) => path in (answers.files ?? {}) || (answers.links ?? []).includes(path),
    isLink: (path) => (answers.links ?? []).includes(path),
    read: (path) => answers.files?.[path],
    resolves: async (host) => (answers.hosts ?? []).includes(host),
  }
}
