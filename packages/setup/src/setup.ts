// `setup`: set this Mac up from the dotfiles. Spike (2026-12-07): plain lines,
// no spinner; Clack comes once it has been seen running. Changes the Mac:
// until the cutover, run it only with --dry-run.
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Command } from 'commander'
import pc from 'picocolors'
import { createRun, type RunEvent } from './run.ts'
import { setup, setupSteps } from './steps.ts'
import { dryRunSystem, loggingSystem, macSystem } from './system.ts'

const program = new Command('setup')
  .description('Set this Mac up from the dotfiles: installs, links and configures.')
  .option('--dry-run', 'print the commands and writes each step would make; change nothing')
  .option('--debug', 'log each command run and file read, and what came back (on stderr)')
  .parse()
const opts = program.opts<{ dryRun?: boolean; debug?: boolean }>()

const reads = opts.dryRun
  ? dryRunSystem(macSystem, (line) => console.log(pc.cyan(`  ${line}`)))
  : macSystem
const system = opts.debug
  ? loggingSystem(reads, (line) => console.error(pc.dim(`· ${line}`)))
  : reads

const reporter = (event: RunEvent) => {
  switch (event.type) {
    case 'started':
      console.log(pc.bold(`→ ${event.step}`))
      break
    case 'output':
      console.log(pc.dim(`  ${event.line}`))
      break
    case 'skipped':
      console.log(`${pc.dim('-')} ${event.step} ${pc.dim('already done')}`)
      break
    case 'finished':
      console.log(
        `${pc.green('✓')} ${event.step} ${pc.dim(`${(event.durationMs / 1000).toFixed(1)}s`)}`,
      )
      break
    case 'failed':
      console.log(`${pc.red('✗')} ${event.step}: ${event.message}`)
      break
    case 'cancelled':
      console.log(`${pc.yellow('!')} ${event.step} cancelled`)
      break
    case 'interactive-started':
      console.log(pc.dim(`  ${event.command} (may ask you something)`))
      break
    case 'interactive-finished':
      break
  }
}

// Ctrl-C reaches the running command too; aborting stops the run after it.
const controller = new AbortController()
process.on('SIGINT', () => controller.abort())

// A dry run changes nothing, so its log goes to a temp folder.
const logFile = join(
  opts.dryRun
    ? mkdtempSync(join(tmpdir(), 'setup-dry-run-'))
    : join(homedir(), '.local/state/dotfiles-setup/logs'),
  `${new Date().toISOString().replaceAll(':', '-')}.log`,
)
const run = createRun({
  labels: setupSteps,
  reporter,
  logFile,
  system,
  signal: controller.signal,
})

await setup(run, system, {
  home: homedir(),
  source: resolve(import.meta.dirname, '../../..'),
  shells: '/etc/shells',
  fish: '/opt/homebrew/bin/fish',
})

const result = run.result()
if (result.ok) {
  console.log(pc.green('\nDone.'))
} else {
  const notRun = result.account.filter((a) => a.status === 'not run').map((a) => a.step)
  console.log(result.reason === 'cancelled' ? '\nCancelled.' : '\nStopped at a failed step.')
  if (notRun.length > 0) {
    console.log(`Not run: ${notRun.join(', ')}`)
  }
  console.log(`Log: ${result.logFile}`)
  process.exitCode = 1
}
