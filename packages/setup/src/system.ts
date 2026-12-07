// The port: everything the checks need to know about the system. The real
// adapter reads this Mac; tests pass a fake with canned answers.
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { lookup } from 'node:dns/promises'
import { x } from 'tinyexec'

export type CommandResult = { exitCode: number; stdout: string; stderr: string }

export type System = {
  run(
    command: string,
    args: string[],
    options?: { env?: Record<string, string> },
  ): Promise<CommandResult>
  // Runs a command, passing each line of its output to onLine as it arrives.
  // Aborting the signal kills the command.
  exec(
    command: string,
    args: string[],
    options: {
      signal?: AbortSignal
      onLine: (line: string) => void
      interactive?: boolean
      env?: Record<string, string>
    },
  ): Promise<{ exitCode: number }>
  exists(path: string): boolean
  isLink(path: string): boolean
  read(path: string): string | undefined
  // Writes a file, creating its folder if needed.
  write(path: string, text: string): void
  resolves(host: string): Promise<boolean>
}

export const macSystem: System = {
  async run(command, args, options = {}) {
    const result = await x(command, args, {
      nodeOptions: { env: { ...process.env, ...options.env } },
    })
    return { exitCode: result.exitCode ?? 1, stdout: result.stdout, stderr: result.stderr }
  },
  async exec(command, args, { signal, onLine, interactive, env }) {
    const withEnv = { ...process.env, ...env }
    if (interactive) {
      // The command gets the real terminal, so it can ask for a password.
      const proc = x(command, args, { signal, nodeOptions: { stdio: 'inherit', env: withEnv } })
      await proc
      return { exitCode: proc.exitCode ?? 1 }
    }
    // No stdin: a command that asks for input ends instead of waiting for it.
    const proc = x(command, args, {
      signal,
      nodeOptions: { stdio: ['ignore', 'pipe', 'pipe'], env: withEnv },
    })
    try {
      for await (const line of proc) {
        onLine(line)
      }
    } catch {
      // Aborting the signal kills the command, which ends the output early.
    }
    return { exitCode: proc.exitCode ?? 1 }
  },
  exists: (path) => existsSync(path),
  isLink: (path) => existsSync(path) && lstatSync(path).isSymbolicLink(),
  read: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
  write(path, text) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  },
  async resolves(host) {
    try {
      await lookup(host)
      return true
    } catch {
      return false
    }
  },
}

// Wraps a System and logs every call and its result, for `setup check --debug`.
export function loggingSystem(inner: System, log: (line: string) => void): System {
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
    async exec(command, args, options) {
      const result = await inner.exec(command, args, options)
      log(`exec     ${[command, ...args].join(' ')} → exit ${result.exitCode}`)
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
    write(path, text) {
      inner.write(path, text)
      log(`write    ${path}`)
    },
    async resolves(host) {
      const answer = await inner.resolves(host)
      log(`resolves ${host} → ${answer ? 'yes' : 'no'}`)
      return answer
    },
  }
}

// The adapter behind `setup --dry-run`: reads go through, so each step's
// guard sees the real state; commands and writes are printed instead, and a
// command is reported as having succeeded. Steps run through `exec`; `run` is
// for reading (the checks), so it goes through too.
export function dryRunSystem(inner: System, log: (line: string) => void): System {
  return {
    ...inner,
    async exec(command, args) {
      log(`would run:   ${[command, ...args].join(' ')}`)
      return { exitCode: 0 }
    },
    write(path) {
      log(`would write: ${path}`)
    },
  }
}
