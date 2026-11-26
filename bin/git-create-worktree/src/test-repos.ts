import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { x } from 'tinyexec'
import type { Reporter, ReporterEvent } from './reporter.ts'

// Tests run git against throwaway repositories. The user's own git config
// (signing, hooks, aliases) would leak into them, so it is switched off here.
const gitEnv = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}
Object.assign(process.env, gitEnv)

export async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await x('git', args, {
    nodeOptions: { cwd },
    throwOnError: true,
  })
  return result.stdout.trim()
}

export type TestRepos = {
  // The folder that holds the bare `.git` folder and the worktrees beside it.
  projectRoot: string
  // The `main` worktree inside the project root.
  mainWorktree: string
  // A bare repository that plays the part of `origin`.
  origin: string
  // A scratch folder outside any repository.
  outsideAnyRepo: string
  // Where the tool writes its log files during the test.
  logDir: string
  cleanUp: () => void
}

function writeFiles(folder: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(folder, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
}

async function commit(worktree: string, message: string, files: Record<string, string> = {}) {
  writeFiles(worktree, files)
  await git(worktree, 'add', '--all')
  await git(worktree, 'commit', '--allow-empty', '-m', message)
}

// Builds the layout the tool expects: a bare repository in `<root>/.git`,
// a `main` worktree beside it, and an `origin` it fetches from. `files` are
// committed to main, so every new worktree starts with them.
export async function projectWithMainWorktree(
  files: Record<string, string> = {},
): Promise<TestRepos> {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'gcw-test-')))
  const origin = join(base, 'origin.git')
  const seed = join(base, 'seed')
  const projectRoot = join(base, 'project')
  const mainWorktree = join(projectRoot, 'main')
  const outsideAnyRepo = join(base, 'outside')
  mkdirSync(outsideAnyRepo)

  await git(base, 'init', '--bare', '--initial-branch=main', origin)
  await git(base, 'clone', origin, seed)
  await commit(seed, 'first commit', files)
  await git(seed, 'push', 'origin', 'main')

  mkdirSync(projectRoot)
  await git(projectRoot, 'clone', '--bare', origin, '.git')
  await git(
    projectRoot,
    'config',
    'remote.origin.fetch',
    '+refs/heads/*:refs/remotes/origin/*',
  )
  await git(projectRoot, 'fetch', 'origin')
  await git(projectRoot, 'worktree', 'add', 'main', 'main')

  return {
    projectRoot,
    mainWorktree,
    origin,
    outsideAnyRepo,
    logDir: join(base, 'logs'),
    cleanUp: () => rmSync(base, { recursive: true, force: true }),
  }
}

// An ordinary clone: the `.git` folder sits inside the working folder.
export async function ordinaryClone(repos: TestRepos): Promise<string> {
  const clone = join(repos.outsideAnyRepo, 'plain-clone')
  await git(repos.outsideAnyRepo, 'clone', repos.origin, clone)
  return clone
}

// A local branch made from main, with commits of its own.
export async function localBranchAheadOfMain(
  repos: TestRepos,
  branch: string,
  commits: string[],
) {
  const scratch = join(repos.projectRoot, 'scratch-for-branch')
  await git(repos.projectRoot, 'worktree', 'add', '-b', branch, scratch, 'origin/main')
  for (const message of commits) {
    await commit(scratch, message)
  }
  await git(repos.projectRoot, 'worktree', 'remove', scratch)
}

// A local branch that shares no history with main, like a branch made
// before main's history was rewritten.
export async function localBranchWithUnrelatedHistory(
  repos: TestRepos,
  branch: string,
  subject: string,
) {
  const emptyTree = await git(
    repos.projectRoot,
    'hash-object',
    '-t',
    'tree',
    '-w',
    '/dev/null',
  )
  const commitHash = await git(repos.projectRoot, 'commit-tree', emptyTree, '-m', subject)
  await git(repos.projectRoot, 'branch', branch, commitHash)
}

// Pushes a commit to a branch on origin, the way a colleague would, without
// the project fetching it. Returns the new commit's hash.
export async function pushToOriginWithoutFetching(
  repos: TestRepos,
  branch: string,
  subject: string,
): Promise<string> {
  const seed = mkdtempSync(join(repos.outsideAnyRepo, 'colleague-'))
  await git(repos.outsideAnyRepo, 'clone', repos.origin, seed)
  await git(seed, 'switch', '-C', branch)
  await commit(seed, subject)
  await git(seed, 'push', 'origin', branch)
  return git(seed, 'rev-parse', 'HEAD')
}

// A branch that exists on origin but not locally, fetched so that its
// remote-tracking ref is known.
export async function remoteOnlyBranch(repos: TestRepos, branch: string, subject: string) {
  await pushToOriginWithoutFetching(repos, branch, subject)
  await git(repos.projectRoot, 'fetch', 'origin')
}

export async function localBranchExists(repos: TestRepos, branch: string) {
  const list = await git(repos.projectRoot, 'branch', '--list', branch)
  return list !== ''
}

export async function remoteBranchExists(repos: TestRepos, branch: string) {
  const list = await git(repos.projectRoot, 'ls-remote', '--heads', 'origin', branch)
  return list !== ''
}

export function writeWorktreeRc(repos: TestRepos, content: string) {
  writeFileSync(join(repos.projectRoot, '.worktreerc'), content)
}

// Keeps every event the tool reports, so tests can check what happened and
// in which order without reading terminal output.
export function recordingReporter(): Reporter & { events: ReporterEvent[] } {
  const events: ReporterEvent[] = []
  return {
    events,
    report: (event) => {
      events.push(event)
    },
  }
}

export function startedSteps(reporter: { events: ReporterEvent[] }) {
  return reporter.events
    .filter((event) => event.type === 'step-started')
    .map((event) => event.step)
}
