// The step runner: runs named steps in order and reports what happened.
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { System } from './system.ts'

export type RunEvent =
  | { type: 'started'; step: string }
  | { type: 'skipped'; step: string; reason: 'already done' }
  | { type: 'finished'; step: string; durationMs: number }
  | { type: 'failed'; step: string; message: string }
  | { type: 'output'; step: string; line: string }
  // No output for a while: still running, not stuck (Homebrew downloads in
  // silence). Every 2 minutes; never during an interactive command.
  | { type: 'quiet'; step: string; quietMs: number }
  | { type: 'cancelled'; step: string }
  | { type: 'interactive-started'; step: string; command: string }
  | { type: 'interactive-finished'; step: string; exitCode: number }

type StepResult = void | 'already done'
type StepTools = {
  output: (line: string) => void
  exec: (
    command: string,
    args: string[],
    options?: { interactive?: boolean; env?: Record<string, string> },
  ) => Promise<void>
}
type StepStatus = 'finished' | 'skipped' | 'failed' | 'cancelled' | 'not run'

export type RunResult =
  | { ok: true }
  | {
      ok: false
      reason: 'step-failed' | 'cancelled'
      account: { step: string; status: StepStatus }[]
      logFile: string
    }

function logLine(event: RunEvent): string {
  switch (event.type) {
    case 'started':
      return `${event.step}: started`
    case 'skipped':
      return `${event.step}: skipped (${event.reason})`
    case 'finished':
      return `${event.step}: finished in ${Math.round(event.durationMs)}ms`
    case 'failed':
      return `${event.step}: failed: ${event.message}`
    case 'output':
      return `${event.step}: ${event.line}`
    case 'quiet':
      return `${event.step}: still running, no output for ${Math.round(event.quietMs / 60_000)}m`
    case 'cancelled':
      return `${event.step}: cancelled`
    case 'interactive-started':
      return `${event.step}: interactive command started: ${event.command}`
    case 'interactive-finished':
      return `${event.step}: interactive command finished (exit ${event.exitCode})`
  }
}

export type RunOptions = {
  labels: string[]
  reporter: (event: RunEvent) => void
  logFile: string
  system: System
  // Aborted by the CLI on Ctrl-C.
  signal?: AbortSignal
}

const quietInterval = 2 * 60_000

export function createRun({ labels, reporter: reportToUser, logFile, system, signal }: RunOptions) {
  mkdirSync(dirname(logFile), { recursive: true })
  const writeLog = (line: string) => {
    appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`)
  }
  const reporter = (event: RunEvent) => {
    writeLog(logLine(event))
    reportToUser(event)
  }
  const statuses = new Map<string, StepStatus>(labels.map((label) => [label, 'not run']))
  // Why the run stopped early, if it did.
  let stopped: 'step-failed' | 'cancelled' | undefined

  return {
    async step(label: string, callback: (tools: StepTools) => Promise<StepResult>): Promise<void> {
      if (signal?.aborted && !stopped) {
        stopped = 'cancelled'
      }
      if (stopped) {
        return
      }
      reporter({ type: 'started', step: label })
      const startedAt = performance.now()
      // The quiet clock: restarted by output, stopped while an interactive
      // command has the terminal and when the step ends.
      let quietTimer: ReturnType<typeof setTimeout> | undefined
      let quietMs = 0
      const stopQuietClock = () => clearTimeout(quietTimer)
      const startQuietClock = () => {
        stopQuietClock()
        quietTimer = setTimeout(() => {
          quietMs += quietInterval
          reporter({ type: 'quiet', step: label, quietMs })
          startQuietClock()
        }, quietInterval)
        quietTimer.unref?.()
      }
      startQuietClock()
      try {
        const output = (line: string) => {
          quietMs = 0
          startQuietClock()
          reporter({ type: 'output', step: label, line })
        }
        const exec = async (
          command: string,
          args: string[],
          {
            interactive = false,
            env,
          }: { interactive?: boolean; env?: Record<string, string> } = {},
        ) => {
          const commandLine = [command, ...args].join(' ')
          if (interactive) {
            stopQuietClock()
            reporter({ type: 'interactive-started', step: label, command: commandLine })
          }
          const { exitCode } = await system.exec(command, args, {
            signal,
            onLine: output,
            interactive,
            env,
          })
          if (interactive) {
            reporter({ type: 'interactive-finished', step: label, exitCode })
            quietMs = 0
            startQuietClock()
          }
          if (exitCode !== 0) {
            throw new Error(`${commandLine} exited with ${exitCode}`)
          }
        }
        const result = await callback({ output, exec })
        if (result === 'already done') {
          statuses.set(label, 'skipped')
          reporter({ type: 'skipped', step: label, reason: 'already done' })
          return
        }
        statuses.set(label, 'finished')
        reporter({ type: 'finished', step: label, durationMs: performance.now() - startedAt })
      } catch (error) {
        if (signal?.aborted) {
          stopped = 'cancelled'
          statuses.set(label, 'cancelled')
          reporter({ type: 'cancelled', step: label })
          return
        }
        stopped = 'step-failed'
        statuses.set(label, 'failed')
        reporter({
          type: 'failed',
          step: label,
          message: error instanceof Error ? error.message : String(error),
        })
      } finally {
        stopQuietClock()
      }
    },

    // A line for the log file only, from outside any step.
    log(line: string): void {
      writeLog(line)
    },

    result(): RunResult {
      if (!stopped) {
        return { ok: true }
      }
      const account = [...statuses].map(([step, status]) => ({ step, status }))
      return { ok: false, reason: stopped, account, logFile }
    },
  }
}

export type Run = ReturnType<typeof createRun>
