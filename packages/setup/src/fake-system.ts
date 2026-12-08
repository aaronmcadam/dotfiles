// The test adapter: canned answers, keyed by the exact command line. A command
// with no answer behaves as not installed (exit 127).
import type { System, CommandResult } from './system.ts'

export type FakeAnswers = {
  runs?: Record<string, Partial<CommandResult>>
  files?: Record<string, string>
  links?: string[]
  hosts?: string[]
  // Answers to askSecret, in order.
  secrets?: string[]
}

export type FakeSystem = System & {
  // Every command line, plus `ask <prompt>` and `remove <path>`, in order.
  calls: string[]
  asked: string[]
  // The env each command was given, by command line.
  envs: Record<string, Record<string, string> | undefined>
  // The mode each file was written with, by path.
  modes: Record<string, number | undefined>
}

export function fakeSystem(answers: FakeAnswers = {}): FakeSystem {
  const calls: string[] = []
  const asked: string[] = []
  const envs: FakeSystem['envs'] = {}
  const modes: FakeSystem['modes'] = {}
  const secrets = [...(answers.secrets ?? [])]
  // Files written during the test join the canned ones.
  const files: Record<string, string> = { ...answers.files }
  return {
    calls,
    asked,
    envs,
    modes,
    async run(command, args) {
      const line = [command, ...args].join(' ')
      calls.push(line)
      const answer = answers.runs?.[line]
      if (answer === undefined) {
        return { exitCode: 127, stdout: '', stderr: `${command}: command not found` }
      }
      return { exitCode: 0, stdout: '', stderr: '', ...answer }
    },
    async exec(command, args, { onLine, interactive, env }) {
      envs[[command, ...args].join(' ')] = env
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
    // A folder's names come from the files under it.
    list: (path) =>
      Object.keys(files)
        .filter((file) => file.startsWith(`${path}/`) && files[file] !== undefined)
        .map((file) => file.slice(path.length + 1).split('/')[0] ?? ''),
    write(path, text, { mode } = {}) {
      files[path] = text
      modes[path] = mode
    },
    remove(path) {
      calls.push(`remove ${path}`)
      for (const file of Object.keys(files)) {
        if (file === path || file.startsWith(`${path}/`)) {
          delete files[file]
        }
      }
    },
    async askSecret(prompt) {
      calls.push(`ask ${prompt}`)
      asked.push(prompt)
      return secrets.shift() ?? ''
    },
    resolves: async (host) => (answers.hosts ?? []).includes(host),
  }
}
