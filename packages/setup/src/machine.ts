// The port: everything the checks need to know about the machine. The real
// adapter reads this Mac; tests pass a fake with canned answers.
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { lookup } from 'node:dns/promises'
import { x } from 'tinyexec'

export type RunResult = { exitCode: number; stdout: string; stderr: string }

export type Machine = {
  run(
    command: string,
    args: string[],
    options?: { env?: Record<string, string> },
  ): Promise<RunResult>
  exists(path: string): boolean
  isLink(path: string): boolean
  read(path: string): string | undefined
  resolves(host: string): Promise<boolean>
}

export const realMachine: Machine = {
  async run(command, args, options = {}) {
    const result = await x(command, args, {
      nodeOptions: { env: { ...process.env, ...options.env } },
    })
    return { exitCode: result.exitCode ?? 1, stdout: result.stdout, stderr: result.stderr }
  },
  exists: (path) => existsSync(path),
  isLink: (path) => existsSync(path) && lstatSync(path).isSymbolicLink(),
  read: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
  async resolves(host) {
    try {
      await lookup(host)
      return true
    } catch {
      return false
    }
  },
}

// Wraps a Machine and logs every call and its result, for `setup check --debug`.
export function loggingMachine(inner: Machine, log: (line: string) => void): Machine {
  const firstLine = (text: string) => text.trim().split('\n')[0] ?? ''
  return {
    async run(command, args, options) {
      const result = await inner.run(command, args, options)
      const output = firstLine(result.stdout) || firstLine(result.stderr)
      log(
        `run      ${[command, ...args].join(' ')} → exit ${result.exitCode}${output ? `: ${output}` : ''}`,
      )
      return result
    },
    exists(path) {
      const answer = inner.exists(path)
      log(`exists   ${path} → ${answer ? 'yes' : 'no'}`)
      return answer
    },
    isLink(path) {
      const answer = inner.isLink(path)
      log(`link     ${path} → ${answer ? 'yes' : 'no'}`)
      return answer
    },
    read(path) {
      const text = inner.read(path)
      const lines = text === undefined ? 0 : text.split('\n').filter(Boolean).length
      log(
        `read     ${path} → ${text === undefined ? 'missing' : `${lines} line${lines === 1 ? '' : 's'}`}`,
      )
      return text
    },
    async resolves(host) {
      const answer = await inner.resolves(host)
      log(`resolves ${host} → ${answer ? 'yes' : 'no'}`)
      return answer
    },
  }
}
