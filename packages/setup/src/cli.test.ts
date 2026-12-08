// `azdot`: the one command, with `setup` and `check` under it. Each command's
// own behaviour is tested elsewhere (check.test.ts, steps.test.ts); these only
// check that the program finds its commands.
import { resolve } from 'node:path'
import { x } from 'tinyexec'
import { expect, test } from 'vitest'

const cli = resolve(import.meta.dirname, 'cli.ts')

test('--help lists the setup and check commands', async () => {
  const run = await x('node', [cli, '--help'])

  expect(run.exitCode).toBe(0)
  expect(run.stdout).toContain('Usage: azdot')
  expect(run.stdout).toMatch(/^\s+setup\b/m)
  expect(run.stdout).toMatch(/^\s+check\b/m)
})

test('an unknown command fails and says so', async () => {
  const run = await x('node', [cli, 'upgrade'])

  expect(run.exitCode).toBe(1)
  expect(run.stderr).toContain("unknown command 'upgrade'")
})
