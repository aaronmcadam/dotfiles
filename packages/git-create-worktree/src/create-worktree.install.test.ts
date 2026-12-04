import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { createWorktree } from './create-worktree.ts'
import { detectPackageManager } from './package-manager.ts'
import {
  projectWithMainWorktree,
  recordingReporter,
  startedSteps,
  writeWorktreeRc,
  type TestRepos,
} from './test-repos.ts'

const packageJson = JSON.stringify({ name: 'example' })
const packageJsonWithBootstrap = JSON.stringify({
  name: 'example',
  scripts: { bootstrap: `node -e "require('fs').writeFileSync('bootstrapped', '')"` },
})

describe('picking the package manager from the lockfile', () => {
  const folders: string[] = []

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  function folderWith(...fileNames: string[]) {
    const folder = mkdtempSync(join(tmpdir(), 'gcw-pm-'))
    folders.push(folder)
    for (const name of fileNames) {
      writeFileSync(join(folder, name), name === 'package.json' ? packageJson : '')
    }
    return folder
  }

  test('a pnpm lockfile picks pnpm', () => {
    const folder = folderWith('package.json', 'pnpm-lock.yaml')

    expect(detectPackageManager(folder)).toEqual({ name: 'pnpm', installCommand: 'pnpm install' })
  })

  test('a yarn lockfile picks yarn', () => {
    const folder = folderWith('package.json', 'yarn.lock')

    expect(detectPackageManager(folder)).toEqual({ name: 'yarn', installCommand: 'yarn install' })
  })

  test('a bun lockfile picks bun', () => {
    const folder = folderWith('package.json', 'bun.lockb')

    expect(detectPackageManager(folder)).toEqual({ name: 'bun', installCommand: 'bun install' })
  })

  test('an npm lockfile picks npm', () => {
    const folder = folderWith('package.json', 'package-lock.json')

    expect(detectPackageManager(folder)).toEqual({ name: 'npm', installCommand: 'npm install' })
  })

  test('a package.json without a lockfile picks npm', () => {
    const folder = folderWith('package.json')

    expect(detectPackageManager(folder)).toEqual({ name: 'npm', installCommand: 'npm install' })
  })

  test('a folder without package.json or a lockfile picks nothing', () => {
    const folder = folderWith()

    expect(detectPackageManager(folder)).toBeUndefined()
  })
})

describe('install, bootstrap and post-setup in the new worktree', () => {
  let repos: TestRepos

  afterEach(() => {
    repos.cleanUp()
  })

  async function createAddThing() {
    const reporter = recordingReporter()
    await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: false,
      reporter,
      logDir: repos.logDir,
    })
    return { reporter, worktreePath: join(repos.projectRoot, 'add-thing') }
  }

  test('an install command in .worktreerc replaces the detected one', async () => {
    repos = await projectWithMainWorktree({
      'package.json': packageJson,
      'pnpm-lock.yaml': '',
    })
    writeWorktreeRc(repos, 'install_cmd="touch installed-by-config"\n')

    const { worktreePath } = await createAddThing()

    expect(existsSync(join(worktreePath, 'installed-by-config'))).toBe(true)
  })

  test('the bootstrap script runs when package.json has one', async () => {
    repos = await projectWithMainWorktree({ 'package.json': packageJsonWithBootstrap })
    writeWorktreeRc(repos, 'install_cmd="true"\n')

    const { worktreePath } = await createAddThing()

    expect(existsSync(join(worktreePath, 'bootstrapped'))).toBe(true)
  })

  test('the bootstrap step is skipped when package.json has no bootstrap script', async () => {
    repos = await projectWithMainWorktree({ 'package.json': packageJson })
    writeWorktreeRc(repos, 'install_cmd="true"\n')

    const { reporter } = await createAddThing()

    expect(startedSteps(reporter)).not.toContain('bootstrap')
  })

  test('the post-setup command runs inside the new worktree', async () => {
    repos = await projectWithMainWorktree()
    writeWorktreeRc(repos, 'post_setup="touch post-setup-ran"\n')

    const { worktreePath } = await createAddThing()

    expect(existsSync(join(worktreePath, 'post-setup-ran'))).toBe(true)
  })

  test('the post-setup step is skipped when none is configured', async () => {
    repos = await projectWithMainWorktree()

    const { reporter } = await createAddThing()

    expect(startedSteps(reporter)).not.toContain('post-setup')
  })
})

describe('the bootstrap script runs with the detected package manager', () => {
  let repos: TestRepos

  afterEach(() => {
    repos.cleanUp()
  })

  // The log names each step's command, so it shows which package manager ran
  // the bootstrap script even when that one isn't installed here.
  async function bootstrapCommandWith(lockfile: string) {
    repos = await projectWithMainWorktree({
      'package.json': packageJsonWithBootstrap,
      [lockfile]: '',
    })
    writeWorktreeRc(repos, 'install_cmd="true"\n')
    const result = await createWorktree({
      cwd: repos.projectRoot,
      target: { branch: 'add-thing' },
      push: false,
      reporter: recordingReporter(),
      logDir: repos.logDir,
    })
    const logPath = 'logPath' in result ? result.logPath : ''
    return readFileSync(logPath, 'utf8')
  }

  test('a pnpm lockfile runs pnpm run bootstrap', async () => {
    expect(await bootstrapCommandWith('pnpm-lock.yaml')).toContain('(pnpm run bootstrap)')
  })

  test('a yarn lockfile runs yarn run bootstrap', async () => {
    expect(await bootstrapCommandWith('yarn.lock')).toContain('(yarn run bootstrap)')
  })

  test('a bun lockfile runs bun run bootstrap', async () => {
    expect(await bootstrapCommandWith('bun.lockb')).toContain('(bun run bootstrap)')
  })
})
