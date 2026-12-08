import type { Created, PostSetup } from './create-worktree.ts'
import type { BranchTip, Failure } from './preconditions.ts'

// The host a network step waits on, taken from the remote's URL. A local
// path has no host, so the path itself is shown.
export function remoteHost(url: string): string {
  if (/^[a-z][a-z+.-]*:\/\//i.test(url)) {
    return new URL(url).host
  }
  const scpStyle = /^(?:[^@/]+@)?([^:/]+):/.exec(url)
  if (scpStyle?.[1] !== undefined) {
    return scpStyle[1]
  }
  return url
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) {
    return `${(Math.round(ms / 100) / 10).toFixed(1)}s`
  }
  const totalSeconds = Math.floor(ms / 1000)
  return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`
}

// `paintTime` lets the terminal layer colour the elapsed time; tests leave it plain.
export function formatRunningStep(
  step: { label: string; elapsedMs: number; network: boolean },
  paintTime: (time: string) => string = (time) => time,
): string {
  const line = `${step.label} · ${paintTime(formatDuration(step.elapsedMs))}`
  return step.network ? `${line} · Ctrl-C to stop` : line
}

function formatTip(tip: BranchTip, base: string) {
  const history =
    tip.history.kind === 'shared'
      ? `${tip.history.ahead} ahead, ${tip.history.behind} behind ${base}`
      : `shares no history with ${base}`
  return [`    ${tip.hash} ${tip.date} ${tip.subject}`, `    ${history}`]
}

export function formatUnmetPreconditions(failures: Failure[], base: string): string {
  const lines: string[] = []
  for (const failure of failures) {
    lines.push(`• ${failure.message}`)
    if (failure.kind === 'local-branch-exists' || failure.kind === 'remote-branch-exists') {
      lines.push(...formatTip(failure.tip, base))
    }
  }
  return lines.join('\n')
}

// The commands that undo what a stopped run created, newest first: the
// worktree has to go before its branch can be deleted. Each runs from
// anywhere, because `-C` points git at the project.
function undoCommand(item: Created, projectRoot: string) {
  if (item.kind === 'remote-branch') {
    return `git -C ${projectRoot} push ${item.remote} --delete ${item.name}`
  }
  if (item.kind === 'worktree') {
    return `git -C ${projectRoot} worktree remove --force ${item.path}`
  }
  return `git -C ${projectRoot} branch -D ${item.name}`
}

function describeCreated(item: Created) {
  if (item.kind === 'remote-branch') {
    return `Remote branch ${item.remote}/${item.name}`
  }
  if (item.kind === 'worktree') {
    return `Worktree ${item.path}`
  }
  return `Branch ${item.name}`
}

export function undoCommands(created: Created[], projectRoot: string): string[] {
  return [...created].reverse().map((item) => undoCommand(item, projectRoot))
}

export function formatFailureSummary(stopped: {
  created: Created[]
  projectRoot: string
  postSetup: PostSetup
}): string {
  if (stopped.created.length === 0) {
    return 'Nothing was created.'
  }
  const lines = ['Created before stopping, newest first. To undo:']
  for (const item of [...stopped.created].reverse()) {
    lines.push(`• ${describeCreated(item)}`, `    ${undoCommand(item, stopped.projectRoot)}`)
  }
  if (stopped.postSetup.kind === 'ran') {
    lines.push(
      `Post-setup ran ${stopped.postSetup.command} and may have created files outside the worktree.`,
    )
  }
  return lines.join('\n')
}
