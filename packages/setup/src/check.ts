// `azdot check`: report whether this Mac matches the dotfiles. Changes nothing.
import { resolve } from 'node:path'
import pc from 'picocolors'
import { check, systemChecks } from './checks.ts'
import { loggingSystem, macSystem } from './system.ts'

export type CheckOptions = {
  home: string
  source: string
  shells: string
  loginShell?: string
  fish: string
  json?: boolean
  only?: 'home' | 'system'
  debug?: boolean
}

// Returns the exit code: 0 when every step is done.
export async function runCheck(opts: CheckOptions): Promise<number> {
  const system = opts.debug
    ? loggingSystem(macSystem, (line) => console.error(pc.dim(`· ${line}`)))
    : macSystem
  const home = resolve(opts.home)
  const source = resolve(opts.source)
  const results = [
    ...(opts.only === 'system'
      ? []
      : await check(system, {
          home,
          source,
          shells: opts.shells,
          fish: opts.fish,
          loginShell: opts.loginShell,
        })),
    ...(opts.only === 'home' ? [] : await systemChecks(system, { home, source })),
  ]

  const notDone = results.filter((r) => r.state !== 'done').length
  if (opts.json) {
    console.log(JSON.stringify(results))
  } else {
    const mark = {
      done: pc.green('✓'),
      missing: pc.red('✗'),
      drifted: pc.yellow('!'),
      skipped: pc.dim('-'),
    }
    const width = Math.max(...results.map((r) => r.step.length))
    for (const r of results) {
      console.log(
        `${mark[r.state]} ${r.step.padEnd(width)}  ${r.state === 'done' ? pc.dim(r.detail) : r.detail}`,
      )
    }
    console.log(
      notDone === 0
        ? pc.green('\nEverything is set up.')
        : `\n${notDone} of ${results.length} steps need attention.`,
    )
  }
  return notDone === 0 ? 0 : 1
}
