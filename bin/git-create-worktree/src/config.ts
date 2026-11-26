import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type WorktreeConfig = {
  trunk: string
  remote: string
  prefix?: string
  installCmd?: string
  postSetup?: string
}

// Reads `.worktreerc` as plain `KEY=value` lines. Quotes around a value are
// removed; nothing is expanded, unlike the bash script that sourced it.
export function parseWorktreeRc(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) {
      continue
    }
    const equals = line.indexOf('=')
    if (equals === -1) {
      continue
    }
    const key = line.slice(0, equals).trim()
    const value = line.slice(equals + 1).trim()
    const quoted = /^(["'])(.*)\1$/.exec(value)
    values[key] = quoted?.[2] ?? value
  }
  return values
}

export function readWorktreeConfig(projectRoot: string): WorktreeConfig {
  const file = join(projectRoot, '.worktreerc')
  const values = existsSync(file) ? parseWorktreeRc(readFileSync(file, 'utf8')) : {}
  return {
    trunk: values.trunk ?? 'main',
    remote: values.remote ?? 'origin',
    prefix: values.prefix,
    installCmd: values.install_cmd,
    postSetup: values.post_setup,
  }
}
