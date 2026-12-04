import { intro, log, outro, spinner } from '@clack/prompts'
import { Command } from 'commander'
import pc from 'picocolors'
import { createWorktree, type CreateWorktreeResult } from './create-worktree.ts'
import {
  formatDuration,
  formatFailureSummary,
  formatRunningStep,
  formatUnmetPreconditions,
} from './format.ts'
import type { Reporter, StepId } from './reporter.ts'

// Everything the tool draws goes to stderr, because stdout is reserved for
// the worktree path that `gwc` reads.
const output = process.stderr

const networkSteps: StepId[] = ['fetch', 'push']

// Draws every step as one spinner line: its label, an elapsed time that ticks
// each second (a growing time means waiting, not broken), and its latest
// output line in grey. A step's full output is printed when it fails, and
// when it finishes with `verbose`.
function clackReporter(verbose: boolean): Reporter {
  let current: ReturnType<typeof spinner> | undefined
  let ticker: ReturnType<typeof setInterval> | undefined
  let lines: string[] = []
  let label = ''

  function endStep() {
    clearInterval(ticker)
    const finished = { stepSpinner: current, stepLines: lines }
    current = undefined
    lines = []
    return finished
  }

  return {
    report: (event) => {
      if (event.type === 'step-started') {
        label = event.label
        const step = { label, network: networkSteps.includes(event.step) }
        const started = performance.now()
        const running = () => {
          const elapsedMs = performance.now() - started
          const plain = formatRunningStep({ ...step, elapsedMs })
          const latest = lines.at(-1)
          // Keep the line to the terminal width, so the spinner redraws in place.
          const room = (output.columns ?? 80) - plain.length - 8
          const tail =
            latest === undefined || room < 10 ? '' : pc.dim(` · ${latest.slice(0, room)}`)
          return `${formatRunningStep({ ...step, elapsedMs }, pc.cyan)}${tail}`
        }
        current = spinner({ output })
        current.start(running())
        ticker = setInterval(() => current?.message(running()), 1000)
      }
      if (event.type === 'step-output') {
        lines.push(event.line)
      }
      if (event.type === 'step-finished') {
        const { stepSpinner, stepLines } = endStep()
        // The spinner's own stop symbol is a hollow diamond; clearing it and
        // logging success gives a filled green one. `spacing: 0` stops the
        // blank line the cleared spinner would otherwise leave above it.
        stepSpinner?.clear()
        log.success(`${label} ${pc.cyan(formatDuration(event.durationMs))}`, { output, spacing: 0 })
        if (verbose && stepLines.length > 0) {
          log.message(stepLines.join('\n'), { output, spacing: 0 })
        }
      }
      if (event.type === 'step-failed') {
        const { stepSpinner, stepLines } = endStep()
        // On Ctrl-C the spinner has already drawn its own cancelled line.
        if (stepSpinner?.isCancelled !== true) {
          stepSpinner?.error(`${label} failed after ${pc.cyan(formatDuration(event.durationMs))}`)
        }
        if (stepLines.length > 0) {
          log.message(stepLines.join('\n'), { output })
        }
      }
    },
  }
}

function reportResult(result: CreateWorktreeResult) {
  if (result.ok) {
    const upstream = result.upstream.kind === 'pushed' ? result.upstream.ref : 'not pushed (-N)'
    log.success(
      [
        `Path      ${result.worktreePath}`,
        `Branch    ${result.branch}`,
        `Base      ${result.base} @ ${result.baseCommit.slice(0, 7)}`,
        `Upstream  ${upstream}`,
      ].join('\n'),
      { output },
    )
    outro(
      `${pc.green('✔ Ready for dev')} ${pc.dim('in')} ${pc.cyan(formatDuration(result.durationMs))}`,
      { output },
    )
    return
  }
  if (result.reason === 'unmet-preconditions') {
    log.error(formatUnmetPreconditions(result.failures, result.base), { output })
    outro(pc.red('Nothing was created.'), { output })
    return
  }
  const what =
    result.reason === 'cancelled'
      ? `Stopped with Ctrl-C during the ${result.step} step.`
      : `The ${result.step} step failed.`
  log.error(`${what} Full output: ${result.logPath}`, { output })
  log.message(formatFailureSummary(result), { output })
  outro(pc.red('Stopped.'), { output })
}

const program = new Command()
  .name('git-create-worktree')
  .argument('[name]', 'a name that gets the prefix in front to make the branch name')
  .option('-b, --branch <branch>', 'the full name of the branch to create')
  .option('-B, --base <base>', 'the commit or branch to start from (default: <remote>/<trunk>)')
  .option('-p, --prefix <prefix>', 'the prefix for a name given without --branch')
  .option('-N, --no-create-upstream', "don't push the branch or set its upstream")
  .option('-v, --verbose', 'show every output line instead of folding them away')
  .configureOutput({ writeOut: (text) => process.stderr.write(text) })

program.parse()
const options = program.opts<{
  branch?: string
  base?: string
  prefix?: string
  createUpstream: boolean
  verbose?: boolean
}>()
const [name] = program.args

function targetFromArguments(): { branch: string } | { name: string } {
  if (options.branch !== undefined) {
    return { branch: options.branch }
  }
  if (name !== undefined) {
    return { name }
  }
  return program.error('Give a branch with -b, or a name.')
}
const target = targetFromArguments()

// Ctrl-C aborts the run: the running command is stopped, later steps are
// skipped, and the failure summary is printed before exiting.
const controller = new AbortController()
process.on('SIGINT', () => controller.abort())

intro(pc.inverse(' git-create-worktree '), { output })
const result = await createWorktree({
  cwd: process.cwd(),
  target,
  base: options.base,
  prefix: options.prefix,
  push: options.createUpstream,
  reporter: clackReporter(options.verbose === true),
  logDir: '/tmp/git-create-worktree',
  signal: controller.signal,
})
reportResult(result)

if (result.ok) {
  process.stdout.write(`${result.worktreePath}\n`)
} else {
  // 130 is the usual exit code for a run stopped with Ctrl-C.
  process.exitCode = !result.ok && result.reason === 'cancelled' ? 130 : 1
}
