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
