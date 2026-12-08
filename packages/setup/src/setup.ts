// `azdot setup`: set this Mac up from the dotfiles. In a terminal, the run is
// drawn with Clack; otherwise (output piped to a file) as plain lines.
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { intro, isCancel, log, outro, password, spinner } from '@clack/prompts'
import pc from 'picocolors'
import { createRun, type RunEvent } from './run.ts'
import { setup, setupSteps } from './steps.ts'
import { dryRunSystem, loggingSystem, macSystem, type System } from './system.ts'

export type SetupOptions = { dryRun?: boolean; debug?: boolean }

type Display = {
  reporter: (event: RunEvent) => void
  // Prints a line of our own (dry-run and debug lines) without breaking the
  // running step's line.
  print: (line: string, stream?: NodeJS.WriteStream) => void
  // Stops drawing while something else uses the terminal (the password prompt).
  pause: () => void
  resume: () => void
  start: () => void
  end: (lines: string[], ok: boolean) => void
}

function duration(ms: number) {
  const seconds = ms / 1000
  return seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`
}

// Clack's lines for each step, and Clack's spinner for the running step with
// its elapsed time and latest output line. The spinner switches the keyboard to
// raw mode, where Ctrl-C is a keypress that @clack/core's block() answers with
// process.exit(0): setup's cleanup (the askpass folder) would never run. So
// raw mode goes off again after each start, as openclaw does
// (src/cli/progress.ts), and Ctrl-C stays a signal. The cost: keys typed during
// a run show on screen.
function terminalDisplay(output: NodeJS.WriteStream): Display {
  let step: string | undefined
  let lines: string[] = []
  let current: ReturnType<typeof spinner> | undefined

  // The step and its latest output line, kept to one terminal line.
  const label = (latest = '') => {
    if (step === undefined) {
      return ''
    }
    // Spinner frame, " · " and the timer ("[12m 30s]").
    const room = (output.columns ?? 80) - step.length - 17
    return latest !== '' && room > 10 ? `${step} ${pc.dim(`· ${latest.slice(0, room)}`)}` : step
  }
  const startSpinner = () => {
    if (step === undefined || current !== undefined) {
      return
    }
    current = spinner({
      output,
      indicator: 'timer',
      withGuide: false,
      cancelMessage: `${step} cancelled`,
    })
    current.start(label(lines.at(-1)))
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false)
    }
  }
  // Also used while something else needs the keyboard (the password prompt,
  // interactive commands): the spinner reads keys while it runs. A new one
  // starts afterwards, its timer from 0.
  const stopSpinner = () => {
    current?.clear()
    current = undefined
  }
  const endStep = () => {
    stopSpinner()
    step = undefined
  }
  const options = { output, spacing: 0 }

  return {
    reporter: (event) => {
      switch (event.type) {
        case 'started':
          step = event.step
          lines = []
          startSpinner()
          break
        case 'output':
          lines.push(event.line)
          current?.message(label(event.line))
          break
        case 'quiet':
          // The spinner's timer already shows a quiet step is still going.
          break
        case 'skipped':
          endStep()
          log.step(`${event.step} ${pc.dim('already done')}`, options)
          break
        case 'finished':
          endStep()
          log.success(`${event.step} ${pc.cyan(duration(event.durationMs))}`, options)
          break
        case 'failed':
          endStep()
          log.error(`${event.step}: ${event.message}`, options)
          if (lines.length > 0) {
            log.message(pc.dim(lines.slice(-20).join('\n')), options)
          }
          break
        case 'cancelled': {
          // On Ctrl-C the spinner has drawn its own cancelled line.
          const drawn = current?.isCancelled === true
          current = drawn ? undefined : current
          endStep()
          if (!drawn) {
            log.warn(`${event.step} cancelled`, options)
          }
          break
        }
        case 'interactive-started':
          stopSpinner()
          log.message(pc.dim(`${event.command} (may ask you something)`), options)
          break
        case 'interactive-finished':
          startSpinner()
          break
      }
    },
    // Replaces the spinner's line; the spinner redraws below on its next frame.
    print: (line, stream = output) => {
      stream.write(`${current === undefined ? '' : '\r\x1b[2K'}${pc.dim('│')}  ${line}\n`)
    },
    pause: stopSpinner,
    resume: startSpinner,
    start: () => intro(pc.inverse(' azdot setup '), { output }),
    end: (summary, ok) => {
      if (!ok) {
        log.message(summary.join('\n'), { output })
      }
      outro(ok ? pc.green('Done.') : pc.red('Stopped.'), { output })
    },
  }
}

// Output piped to a file: plain lines, as the spike printed them.
function plainDisplay(): Display {
  return {
    reporter: (event) => {
      switch (event.type) {
        case 'started':
          console.log(pc.bold(`→ ${event.step}`))
          break
        case 'output':
          console.log(pc.dim(`  ${event.line}`))
          break
        case 'quiet':
          console.log(
            pc.yellow(`  still running: no output for ${Math.round(event.quietMs / 60_000)}m`),
          )
          break
        case 'skipped':
          console.log(`${pc.dim('-')} ${event.step} ${pc.dim('already done')}`)
          break
        case 'finished':
          console.log(`${pc.green('✓')} ${event.step} ${pc.dim(duration(event.durationMs))}`)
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
    },
    print: (line, stream = process.stdout) => stream.write(`  ${line}\n`),
    pause: () => {},
    resume: () => {},
    start: () => {},
    end: (summary, ok) => {
      console.log(ok ? pc.green('\nDone.') : `\n${summary.join('\n')}`)
    },
  }
}

// Returns the exit code.
export async function runSetup(opts: SetupOptions): Promise<number> {
  const display = process.stdout.isTTY ? terminalDisplay(process.stdout) : plainDisplay()

  // In a terminal, Clack asks for the password, to match the rest of the run.
  // It goes under the dry run, which only says it would ask.
  const mac: System = process.stdout.isTTY
    ? {
        ...macSystem,
        askSecret: async (prompt) => {
          const answer = await password({
            message: prompt.replace(/:\s*$/, ''),
            mask: '•',
          })
          // Ctrl-C at Clack's prompt returns a cancel value instead of exiting.
          if (isCancel(answer)) {
            throw new Error('cancelled at the password prompt')
          }
          return answer
        },
      }
    : macSystem
  const reads = opts.dryRun ? dryRunSystem(mac, (line) => display.print(pc.cyan(line))) : mac
  const logged = opts.debug
    ? loggingSystem(reads, (line) => display.print(pc.dim(`· ${line}`), process.stderr))
    : reads
  // The password prompt needs the keyboard to itself.
  const system: System = {
    ...logged,
    askSecret: async (prompt) => {
      display.pause()
      try {
        return await logged.askSecret(prompt)
      } finally {
        display.resume()
      }
    },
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
    reporter: display.reporter,
    logFile,
    system,
    signal: controller.signal,
  })

  display.start()
  await setup(run, system, {
    home: homedir(),
    source: resolve(import.meta.dirname, '../../..'),
    shells: '/etc/shells',
    fish: '/opt/homebrew/bin/fish',
  })

  const result = run.result()
  if (result.ok) {
    display.end([], true)
    return 0
  }
  const notRun = result.account.filter((a) => a.status === 'not run').map((a) => a.step)
  display.end(
    [
      result.reason === 'cancelled' ? 'Cancelled.' : 'Stopped at a failed step.',
      ...(notRun.length > 0 ? [`Not run: ${notRun.join(', ')}`] : []),
      `Log: ${result.logFile}`,
    ],
    false,
  )
  return 1
}
