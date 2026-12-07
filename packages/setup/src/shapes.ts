// The smoke script's logic: run each real command the checks call and confirm
// its output still has the shape the checks (and their fakes) assume.
import { join } from 'node:path'
import type { System, CommandResult } from './system.ts'

export type Shape = { tool: string; state: 'ok' | 'unexpected' | 'not installed'; detail: string }

export async function shapes(
  system: System,
  options: { home: string; source: string },
): Promise<Shape[]> {
  const { home, source } = options
  const pnpm = join(home, 'Library/pnpm/bin/pnpm')
  const lines = (text: string) => text.split('\n').filter((l) => l.trim() !== '')
  const raw = (r: CommandResult) =>
    `exit ${r.exitCode}: ${(r.stdout + r.stderr).trim() || '(no output)'}`

  // Each probe: the exact command a check runs, and what its output must look like.
  const probes: {
    tool: string
    command: string
    args: string[]
    env?: Record<string, string>
    fits: (r: CommandResult) => boolean
  }[] = [
    {
      tool: 'xcode-select',
      command: 'xcode-select',
      args: ['-p'],
      fits: (r) => r.exitCode === 0 && r.stdout.trim().startsWith('/'),
    },
    {
      tool: 'brew bundle check',
      command: '/opt/homebrew/bin/brew',
      args: ['bundle', 'check', '--file', join(source, 'brew/Brewfile')],
      fits: (r) =>
        (r.exitCode === 0 && r.stdout.includes('dependencies are satisfied')) ||
        (r.exitCode === 1 && (r.stdout + r.stderr).includes("can't satisfy")),
    },
    {
      tool: 'mise ls',
      command: '/opt/homebrew/bin/mise',
      args: ['ls', '--global', '--missing'],
      fits: (r) =>
        r.exitCode === 0 && lines(r.stdout).every((l) => l.trim().split(/\s+/).length >= 2),
    },
    {
      tool: 'fisher list',
      command: '/opt/homebrew/bin/fish',
      args: ['-c', 'fisher list'],
      fits: (r) =>
        r.exitCode === 0 &&
        lines(r.stdout).every((l) => /^([\w.-]+\/[\w.-]+|[/~].*)$/.test(l.trim())),
    },
    {
      tool: 'pnpm verify-deps',
      command: pnpm,
      args: ['--dir', source, '--config.verify-deps-before-run=error', 'run', 'verify-deps'],
      fits: (r) =>
        r.exitCode === 0 ||
        (r.exitCode === 1 && /not up to date|no longer satisfied/.test(r.stdout + r.stderr)),
    },
    {
      tool: 'chezmoi status',
      command: 'chezmoi',
      args: ['status'],
      fits: (r) => r.exitCode === 0 && lines(r.stdout).every((l) => /^[ ADMR]{2} \S/.test(l)),
    },
    {
      tool: 'dscl',
      command: 'dscl',
      args: ['.', '-read', home, 'UserShell'],
      fits: (r) => r.exitCode === 0 && r.stdout.trim().startsWith('UserShell: /'),
    },
  ]

  const results: Shape[] = []
  for (const probe of probes) {
    const result = await system.run(probe.command, probe.args, { env: probe.env })
    if (result.exitCode === 127) {
      results.push({
        tool: probe.tool,
        state: 'not installed',
        detail: `${probe.command} not found`,
      })
    } else {
      results.push({
        tool: probe.tool,
        state: probe.fits(result) ? 'ok' : 'unexpected',
        detail: raw(result),
      })
    }
  }
  return results
}
