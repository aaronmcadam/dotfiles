export type StepId =
  | 'fetch'
  | 'create-worktree'
  | 'push'
  | 'install'
  | 'bootstrap'
  | 'post-setup'

export type ReporterEvent =
  | { type: 'step-started'; step: StepId; label: string }
  | { type: 'step-output'; step: StepId; line: string }
  | { type: 'step-finished'; step: StepId; durationMs: number }
  | { type: 'step-failed'; step: StepId; durationMs: number }

export type Reporter = {
  report: (event: ReporterEvent) => void
}
