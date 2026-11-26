import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { checkPreconditions, type PreconditionOptions } from './preconditions.ts'
import { projectWithMainWorktree, type TestRepos } from './test-repos.ts'

let repos: TestRepos

beforeEach(async () => {
  repos = await projectWithMainWorktree()
})

afterEach(() => {
  repos.cleanUp()
})

function optionsFor(cwd: string, branch: string): PreconditionOptions {
  return { cwd, branch, remote: 'origin', base: 'origin/main' }
}

describe('where the worktree goes', () => {
  test('run from the project root, the worktree goes in the project root', async () => {
    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'add-thing'))

    expect(result).toMatchObject({
      ok: true,
      plan: { worktreePath: join(repos.projectRoot, 'add-thing') },
    })
  })

  test('run from inside the main worktree, the worktree still goes in the project root', async () => {
    const result = await checkPreconditions(optionsFor(repos.mainWorktree, 'add-thing'))

    expect(result).toMatchObject({
      ok: true,
      plan: { worktreePath: join(repos.projectRoot, 'add-thing') },
    })
  })

  test('run from a subfolder of a worktree, the worktree still goes in the project root', async () => {
    const subfolder = join(repos.mainWorktree, 'integrations')
    mkdirSync(subfolder)

    const result = await checkPreconditions(optionsFor(subfolder, 'add-thing'))

    expect(result).toMatchObject({
      ok: true,
      plan: { worktreePath: join(repos.projectRoot, 'add-thing') },
    })
  })

  test('a branch with one slash gets a folder named after the part after the slash', async () => {
    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'feat/X'))

    expect(result).toMatchObject({
      ok: true,
      plan: { worktreePath: join(repos.projectRoot, 'X'), branch: 'feat/X' },
    })
  })

  test('a branch with several slashes gets a folder named after the last part', async () => {
    const result = await checkPreconditions(
      optionsFor(repos.projectRoot, 'aaron/CS-1/add-thing'),
    )

    expect(result).toMatchObject({
      ok: true,
      plan: {
        worktreePath: join(repos.projectRoot, 'add-thing'),
        branch: 'aaron/CS-1/add-thing',
      },
    })
  })

  test('a branch without slashes gets a folder with the same name', async () => {
    const result = await checkPreconditions(optionsFor(repos.projectRoot, 'X'))

    expect(result).toMatchObject({
      ok: true,
      plan: { worktreePath: join(repos.projectRoot, 'X'), branch: 'X' },
    })
  })
})
