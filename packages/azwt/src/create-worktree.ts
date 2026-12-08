import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { x } from 'tinyexec'
import { readWorktreeConfig } from './config.ts'
import { remoteHost } from './format.ts'
import { detectPackageManager } from './package-manager.ts'
import { checkBranchPreconditions, findProject, type Failure } from './preconditions.ts'
import type { Reporter, StepId } from './reporter.ts'

export type CreateWorktreeOptions = {
  cwd: string
  target: { branch: string }
  // Overrides `.worktreerc` and the defaults when given.
  base?: string
  // `-r`: the branch already exists on the remote.
  remoteBranch?: boolean
  push: boolean
  reporter: Reporter
  // The folder log files are written to.
  logDir: string
  // Aborting it (on Ctrl-C) stops the running command and skips the rest.
  signal?: AbortSignal
}

// Something the run made that the failure summary offers to undo.
export type Created =
  | { kind: 'branch'; name: string }
  | { kind: 'worktree'; path: string }
  | { kind: 'remote-branch'; remote: string; name: string }

export type PostSetup = { kind: 'ran'; command: string } | { kind: 'not-run' }

// What a run that stopped part-way leaves behind.
export type Stopped = {
  step: StepId
  logPath: string
  projectRoot: string
  created: Created[]
  postSetup: PostSetup
}

export type CreateWorktreeResult =
  | {
      ok: true
      worktreePath: string
      branch: string
      base: string
      baseCommit: string
      upstream: { kind: 'pushed'; ref: string } | { kind: 'not-pushed' }
      durationMs: number
      logPath: string
    }
  | { ok: false; reason: 'unmet-preconditions'; failures: Failure[]; base: string }
  | ({ ok: false; reason: 'step-failed' } & Stopped)
  | ({ ok: false; reason: 'cancelled' } & Stopped)

type Command = { cwd: string; command: string; args: string[] }

// A run's reporter, the log file every step's output is copied into, and the
// signal that Ctrl-C aborts.
type Run = { reporter: Reporter; logPath: string; signal?: AbortSignal }

// A function rather than an inline check: the signal can be aborted while a
// command runs, which TypeScript's narrowing of an inline check would miss.
function aborted(run: Run) {
  return run.signal?.aborted === true
}

async function runStep(run: Run, step: StepId, label: string, command: Command) {
  if (aborted(run)) {
    return false
  }
  const started = performance.now()
  run.reporter.report({ type: 'step-started', step, label })
  appendFileSync(run.logPath, `\n== ${label} (${command.command} ${command.args.join(' ')})\n`)

  const proc = x(command.command, command.args, {
    nodeOptions: { cwd: command.cwd },
    signal: run.signal,
  })
  try {
    for await (const line of proc) {
      appendFileSync(run.logPath, `${line}\n`)
      run.reporter.report({ type: 'step-output', step, line })
    }
  } catch (error) {
    // Aborting the signal kills the command, which ends the output early.
    appendFileSync(run.logPath, `== stopped: ${String(error)}\n`)
  }

  const durationMs = performance.now() - started
  appendFileSync(run.logPath, `== exit code ${proc.exitCode}\n`)
  if (proc.exitCode === 0 && !aborted(run)) {
    run.reporter.report({ type: 'step-finished', step, durationMs })
    return true
  }
  run.reporter.report({ type: 'step-failed', step, durationMs })
  return false
}

function shell(cwd: string, script: string): Command {
  return { cwd, command: 'bash', args: ['-c', script] }
}

async function gitOutput(cwd: string, args: string[]) {
  const result = await x('git', args, { nodeOptions: { cwd } })
  return result.stdout.trim()
}

function hasBootstrapScript(worktreePath: string) {
  const file = join(worktreePath, 'package.json')
  if (!existsSync(file)) {
    return false
  }
  const packageJson: { scripts?: Record<string, string> } = JSON.parse(readFileSync(file, 'utf8'))
  return packageJson.scripts?.bootstrap !== undefined
}

function startLog(logDir: string, branch: string) {
  mkdirSync(logDir, { recursive: true })
  const stamp = new Date()
    .toISOString()
    .replaceAll(':', '-')
    .replace(/\.\d+Z$/, '')
  const folder = branch.split('/').at(-1) ?? branch
  const logPath = join(logDir, `${stamp}-${folder}.log`)
  appendFileSync(logPath, `azwt: ${branch}\n`)
  return logPath
}

export async function createWorktree(
  options: CreateWorktreeOptions,
): Promise<CreateWorktreeResult> {
  const { cwd, reporter } = options
  const started = performance.now()

  const found = await findProject(cwd)
  if (!found.ok) {
    return {
      ok: false,
      reason: 'unmet-preconditions',
      failures: found.failures,
      base: options.base ?? 'the base',
    }
  }
  const { gitDir } = found.project
  const config = readWorktreeConfig(found.project.projectRoot)
  const base = options.base ?? `${config.remote}/${config.trunk}`
  const branch = options.target.branch
  const host = remoteHost(await gitOutput(gitDir, ['remote', 'get-url', config.remote]))
  const run: Run = {
    reporter,
    logPath: startLog(options.logDir, branch),
    signal: options.signal,
  }
  const created: Created[] = []
  let postSetup: PostSetup = { kind: 'not-run' }
  const failed = (step: StepId): CreateWorktreeResult => ({
    ok: false,
    reason: options.signal?.aborted === true ? 'cancelled' : 'step-failed',
    step,
    logPath: run.logPath,
    projectRoot: found.project.projectRoot,
    created: [...created],
    postSetup,
  })

  const fetched = await runStep(run, 'fetch', `Fetching from ${host}`, {
    cwd: gitDir,
    command: 'git',
    args: ['fetch', config.remote, '--prune'],
  })
  if (!fetched) {
    return failed('fetch')
  }

  const checked = await checkBranchPreconditions(found.project, {
    branch,
    remote: config.remote,
    base,
    remoteBranch: options.remoteBranch,
  })
  if (!checked.ok) {
    return { ok: false, reason: 'unmet-preconditions', failures: checked.failures, base }
  }
  const { worktreePath } = checked.plan
  // A remote branch starts where its author left it, not at the base.
  const startsFrom = options.remoteBranch === true ? `${config.remote}/${branch}` : base
  const baseCommit = await gitOutput(gitDir, ['rev-parse', '--verify', `${startsFrom}^{commit}`])

  // `--no-track` stops git from making the new branch track its base, such
  // as origin/main; the push step sets the branch's own upstream. With `-r`,
  // the new branch tracks the remote one instead, so pull and push work at once.
  const worktreeAdded = await runStep(run, 'create-worktree', `Creating worktree ${worktreePath}`, {
    cwd: gitDir,
    command: 'git',
    args:
      options.remoteBranch === true
        ? ['worktree', 'add', '--track', '-b', branch, worktreePath, `${config.remote}/${branch}`]
        : ['worktree', 'add', '--no-track', '-b', branch, worktreePath, baseCommit],
  })
  if (!worktreeAdded) {
    return failed('create-worktree')
  }
  created.push({ kind: 'branch', name: branch }, { kind: 'worktree', path: worktreePath })

  // A remote branch is pushed already.
  if (options.push && options.remoteBranch !== true) {
    const pushed = await runStep(run, 'push', `Pushing to ${host}`, {
      cwd: worktreePath,
      command: 'git',
      args: ['push', '-u', config.remote, branch],
    })
    if (!pushed) {
      return failed('push')
    }
    created.push({ kind: 'remote-branch', remote: config.remote, name: branch })
  }

  const packageManager = detectPackageManager(worktreePath)
  const installCommand = config.installCmd ?? packageManager?.installCommand
  if (installCommand !== undefined) {
    const installed = await runStep(
      run,
      'install',
      'Installing dependencies',
      shell(worktreePath, installCommand),
    )
    if (!installed) {
      return failed('install')
    }
  }

  if (hasBootstrapScript(worktreePath)) {
    const runner = packageManager?.name ?? 'npm'
    const bootstrapped = await runStep(run, 'bootstrap', 'Running bootstrap script', {
      cwd: worktreePath,
      command: runner,
      args: ['run', 'bootstrap'],
    })
    if (!bootstrapped) {
      return failed('bootstrap')
    }
  }

  if (config.postSetup !== undefined) {
    postSetup = { kind: 'ran', command: config.postSetup }
    const setUp = await runStep(
      run,
      'post-setup',
      'Running post-setup',
      shell(worktreePath, config.postSetup),
    )
    if (!setUp) {
      return failed('post-setup')
    }
  }

  return {
    ok: true,
    worktreePath,
    branch,
    base: startsFrom,
    baseCommit,
    upstream: options.push
      ? { kind: 'pushed', ref: `${config.remote}/${branch}` }
      : { kind: 'not-pushed' },
    durationMs: performance.now() - started,
    logPath: run.logPath,
  }
}
