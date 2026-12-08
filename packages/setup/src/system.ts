// The port: everything the checks need to know about the system. The real
// adapter reads this Mac; tests pass a fake with canned answers.
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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
  // The names in a folder; none if it's missing.
  list(path: string): string[]
  // Writes a file, creating its folder if needed. With a mode (0o700), the
  // file and any folder made for it are private to this user.
  write(path: string, text: string, options?: { mode?: number }): void
  // Deletes a file or a folder with everything in it; nothing if it's missing.
  remove(path: string): void
  // Asks on the terminal without echoing what's typed.
  askSecret(prompt: string): Promise<string>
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
  list: (path) => (existsSync(path) ? readdirSync(path) : []),
  write(path, text, { mode } = {}) {
    mkdirSync(dirname(path), { recursive: true, ...(mode === undefined ? {} : { mode }) })
    writeFileSync(path, text, mode === undefined ? {} : { mode })
    if (mode !== undefined) {
      // writeFileSync's mode applies only to a new file.
      chmodSync(path, mode)
    }
  },
  remove: (path) => rmSync(path, { recursive: true, force: true }),
  askSecret: (prompt) => readSecret(prompt),
  async resolves(host) {
    try {
      await lookup(host)
      return true
    } catch {
      return false
    }
  },
}

// Reads a line from the terminal with echo off. Ctrl-C ends it with an error.
function readSecret(prompt: string): Promise<string> {
  const { stdin, stdout } = process
  if (!stdin.isTTY) {
    return Promise.reject(new Error('needs a terminal to ask for the password'))
  }
  stdout.write(prompt)
  stdin.setRawMode(true)
  stdin.setEncoding('utf8')
  stdin.resume()
  return new Promise((resolve, reject) => {
    let text = ''
    const finish = () => {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
    }
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish()
          resolve(text)
          return
        }
        if (char === '\u0003') {
          finish()
          reject(new Error('cancelled at the password prompt'))
          return
        }
        text = char === '\u007f' || char === '\b' ? text.slice(0, -1) : text + char
      }
    }
    stdin.on('data', onData)
  })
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
    list(path) {
      const names = inner.list(path)
      log(`list     ${path} → ${names.length} name${names.length === 1 ? '' : 's'}`)
      return names
    },
    write(path, text, options) {
      inner.write(path, text, options)
      log(`write    ${path}`)
    },
    remove(path) {
      inner.remove(path)
      log(`remove   ${path}`)
    },
    // The prompt is logged, never the answer.
    async askSecret(prompt) {
      const answer = await inner.askSecret(prompt)
      log(`ask      ${prompt.trim()}`)
      return answer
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
    remove(path) {
      log(`would remove: ${path}`)
    },
    // Nothing runs, so nothing needs the password.
    async askSecret(prompt) {
      log(`would ask:   ${prompt.trim()}`)
      return ''
    },
  }
}
