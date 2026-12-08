// picocolors, which Clack also uses, turns colour on only when stdout is a
// terminal. `azwt` captures stdout to read the worktree path, so colour would
// switch off even though everything is drawn on stderr. Deciding by stderr
// has to happen before those modules load, so the rest is imported after.
if (process.stderr.isTTY && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb') {
  process.env.FORCE_COLOR ??= '1'
}

await import('./main.ts')
