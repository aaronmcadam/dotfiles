// `setup check`: report whether this Mac matches the dotfiles. Changes nothing.
import { resolve } from 'node:path'
import { Command } from 'commander'
import pc from 'picocolors'
import { check, machineChecks } from './checks.ts'
import { loggingMachine, realMachine } from './machine.ts'

const program = new Command('setup check')
  .description('Report whether this Mac matches the dotfiles. Changes nothing.')
  .option('--home <dir>', 'home folder to check', process.env.HOME)
  .option('--source <dir>', 'the dotfiles repo', resolve(import.meta.dirname, '../../..'))
  .option('--shells <file>', 'the shells list', '/etc/shells')
  .option('--login-shell <path>', 'the login shell (default: read with dscl)')
  .option('--fish <path>', "fish's path", '/opt/homebrew/bin/fish')
  .option('--json', 'print the results as JSON (for tests)')
  .option('--debug', 'log every call to the machine and what came back, on stderr')
  .option(
    '--only <group>',
    'check only the home folder steps (home) or the machine-wide ones (machine)',
  )
  .parse()
const opts = program.opts<{
  home: string
  source: string
  shells: string
  loginShell?: string
  fish: string
  json?: boolean
  only?: string
  debug?: boolean
}>()
if (opts.only !== undefined && opts.only !== 'home' && opts.only !== 'machine') {
  program.error(`--only takes home or machine, not ${opts.only}`)
}

const machine = opts.debug
  ? loggingMachine(realMachine, (line) => console.error(pc.dim(`· ${line}`)))
  : realMachine
const home = resolve(opts.home)
const source = resolve(opts.source)
const results = [
  ...(opts.only === 'machine'
    ? []
    : await check(machine, {
        home,
        source,
        shells: opts.shells,
        fish: opts.fish,
        loginShell: opts.loginShell,
      })),
  ...(opts.only === 'home' ? [] : await machineChecks(machine, { home, source })),
]

const notDone = results.filter((r) => r.state !== 'done').length
process.exitCode = notDone === 0 ? 0 : 1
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
