// `setup`'s steps, in order: each step's commands written out, guarded by the
// same check `setup check` reports with.
import { checkChezmoiConfig, checkShellsList, chezmoiConfigPath } from './checks.ts'
import type { Run } from './run.ts'
import type { System } from './system.ts'

export type SetupOptions = { home: string; source: string; shells: string; fish: string }

// The labels, in order, so the run can list the steps that didn't run.
export const setupSteps = ['chezmoi config', 'Dotfiles', 'Fish in shells list']

export async function setup(run: Run, system: System, options: SetupOptions): Promise<void> {
  const { home, source, shells, fish } = options

  await run.step('chezmoi config', async () => {
    if (checkChezmoiConfig(system, options).state === 'done') {
      return 'already done'
    }
    system.write(chezmoiConfigPath(home), `sourceDir = "${source}"\nmode = "symlink"\n`)
  })

  // Always run: cheap and safe to repeat. --no-tty, so a file changed since
  // chezmoi last wrote it fails the step instead of prompting.
  await run.step('Dotfiles', async ({ exec }) => {
    await exec('chezmoi', ['apply', '--no-tty'], { env: { HOME: home } })
  })

  await run.step('Fish in shells list', async ({ exec }) => {
    if (checkShellsList(system, options).state === 'done') {
      return 'already done'
    }
    // Appends fish's path as root. The path and the file are passed as
    // arguments ($1, $2), so neither is ever read as shell code.
    await exec('sudo', ['sh', '-c', 'printf "%s\\n" "$1" >> "$2"', 'sh', fish, shells], {
      interactive: true,
    })
  })
}
