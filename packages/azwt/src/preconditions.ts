import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { x } from 'tinyexec'

export type BranchTip = {
  hash: string
  date: string
  subject: string
  history: { kind: 'shared'; ahead: number; behind: number } | { kind: 'unrelated' }
}

export type Failure =
  | { kind: 'not-a-repository'; message: string }
  | { kind: 'not-a-bare-repository'; message: string }
  | { kind: 'missing-fetch-refspec'; message: string }
  | { kind: 'base-not-found'; message: string }
  | { kind: 'invalid-branch-name'; message: string }
  | { kind: 'folder-exists'; message: string; path: string }
  | { kind: 'local-branch-exists'; message: string; tip: BranchTip }
  | { kind: 'remote-branch-exists'; message: string; tip: BranchTip }
  | { kind: 'remote-branch-missing'; message: string }
  | { kind: 'branch-checked-out'; message: string; path: string }

export type Plan = {
  projectRoot: string
  worktreePath: string
  branch: string
  base: string
}

export type PreconditionResult = { ok: true; plan: Plan } | { ok: false; failures: Failure[] }

export type PreconditionOptions = {
  cwd: string
  branch: string
  remote: string
  base: string
  // `-r`: the branch already exists on the remote.
  remoteBranch?: boolean
}

async function git(cwd: string, args: string[]) {
  const result = await x('git', args, { nodeOptions: { cwd } })
  return { ok: result.exitCode === 0, output: result.stdout.trim() }
}

async function branchTip(gitDir: string, ref: string, base: string): Promise<BranchTip> {
  const log = await git(gitDir, ['log', '-1', '--format=%h%x00%ad%x00%s', '--date=short', ref])
  const [hash = '', date = '', subject = ''] = log.output.split('\0')

  // `git merge-base` exits with 1 when the two commits share no history,
  // which happens when the branch was made before the base was rewritten.
  const mergeBase = await git(gitDir, ['merge-base', base, ref])
  if (!mergeBase.ok) {
    return { hash, date, subject, history: { kind: 'unrelated' } }
  }

  const ahead = await git(gitDir, ['rev-list', '--count', `${base}..${ref}`])
  const behind = await git(gitDir, ['rev-list', '--count', `${ref}..${base}`])
  return {
    hash,
    date,
    subject,
    history: { kind: 'shared', ahead: Number(ahead.output), behind: Number(behind.output) },
  }
}

async function refExists(gitDir: string, ref: string) {
  const result = await git(gitDir, ['rev-parse', '--verify', '--quiet', ref])
  return result.ok
}

// The worktree that has the branch checked out, if any.
async function worktreeWithBranch(gitDir: string, branch: string) {
  const list = await git(gitDir, ['worktree', 'list', '--porcelain'])
  let path: string | undefined
  for (const line of list.output.split('\n')) {
    if (line.startsWith('worktree ')) {
      path = line.slice('worktree '.length)
    }
    if (line === `branch refs/heads/${branch}`) {
      return path
    }
  }
  return undefined
}

export type Project = { gitDir: string; projectRoot: string }

// The repository preconditions. They come before the fetch, which needs a
// repository to fetch into.
export async function findProject(
  cwd: string,
): Promise<{ ok: true; project: Project } | { ok: false; failures: Failure[] }> {
  const commonDir = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (!commonDir.ok) {
    return {
      ok: false,
      failures: [{ kind: 'not-a-repository', message: `${cwd} isn't inside a git repository.` }],
    }
  }
  const gitDir = commonDir.output

  const bare = await git(gitDir, ['config', '--get', 'core.bare'])
  if (bare.output !== 'true') {
    return {
      ok: false,
      failures: [
        {
          kind: 'not-a-bare-repository',
          message: `${gitDir} isn't a bare repository, so the worktree would be created inside the clone.`,
        },
      ],
    }
  }

  // The project root is the folder that holds the bare `.git` folder; the
  // worktrees sit beside it, wherever the tool is run from.
  return { ok: true, project: { gitDir, projectRoot: dirname(gitDir) } }
}

export async function checkPreconditions(
  options: PreconditionOptions,
): Promise<PreconditionResult> {
  const found = await findProject(options.cwd)
  if (!found.ok) {
    return found
  }
  return checkBranchPreconditions(found.project, options)
}

// The preconditions after the fetch, for a project already found.
export async function checkBranchPreconditions(
  project: Project,
  options: Omit<PreconditionOptions, 'cwd'>,
): Promise<PreconditionResult> {
  const { branch, remote, base } = options
  const { gitDir, projectRoot } = project
  // A nested branch name gets its folder in kebab case (feat/x/y → feat-x-y),
  // so branches that share a last part don't collide.
  const folderName = branch.replaceAll('/', '-')
  const worktreePath = join(projectRoot, folderName)
  const failures: Failure[] = []

  // A bare clone has no fetch line for the remote's branches, so a fetch
  // wouldn't update `refs/remotes/<remote>/*` and the remote-branch
  // precondition below would miss branches. The tool doesn't edit git config;
  // it shows the command instead.
  const refspec = `+refs/heads/*:refs/remotes/${remote}/*`
  const fetchLines = await git(gitDir, ['config', '--get-all', `remote.${remote}.fetch`])
  const hasRefspec = fetchLines.output
    .split('\n')
    .some((line) => line.trim().replace(/^\+/, '') === refspec.slice(1))
  if (!hasRefspec) {
    failures.push({
      kind: 'missing-fetch-refspec',
      message: `${remote} has no fetch line for its branches, so remote branches can't be checked. Add one with: git config --add remote.${remote}.fetch '${refspec}'`,
    })
  }

  const validName = await git(gitDir, ['check-ref-format', '--branch', branch])
  if (!validName.ok) {
    failures.push({
      kind: 'invalid-branch-name',
      message: `"${branch}" isn't a valid branch name.`,
    })
  }

  if (existsSync(worktreePath)) {
    failures.push({
      kind: 'folder-exists',
      message: `The folder ${worktreePath} already exists.`,
      path: worktreePath,
    })
  }

  // The branch details below count commits against the base, so they're
  // only worked out once the base is known to exist.
  const baseExists = await refExists(gitDir, `${base}^{commit}`)
  if (!baseExists) {
    failures.push({
      kind: 'base-not-found',
      message: `The base ${base} doesn't exist, even after fetching. Check the -B value.`,
    })
  }

  if (validName.ok && baseExists && options.remoteBranch === true) {
    // Only a branch that's on the remote alone: a review worktree checks
    // branches out detached, so it leaves no local branch behind.
    const checkedOutIn = await worktreeWithBranch(gitDir, branch)
    if (checkedOutIn !== undefined) {
      failures.push({
        kind: 'branch-checked-out',
        message: `The branch ${branch} is checked out in ${checkedOutIn}. To free it, run there: git switch --detach && git branch -d ${branch}`,
        path: checkedOutIn,
      })
    } else if (await refExists(gitDir, `refs/heads/${branch}`)) {
      failures.push({
        kind: 'local-branch-exists',
        message: `The branch ${branch} already exists locally; -r only takes a branch that's on ${remote} alone. If it has nothing you need, delete it: git branch -d ${branch}`,
        tip: await branchTip(gitDir, `refs/heads/${branch}`, base),
      })
    }
    if (!(await refExists(gitDir, `refs/remotes/${remote}/${branch}`))) {
      failures.push({
        kind: 'remote-branch-missing',
        message: `The branch ${branch} isn't on ${remote}. To create it, drop -r.`,
      })
    }
  } else if (validName.ok && baseExists) {
    const localRef = `refs/heads/${branch}`
    if (await refExists(gitDir, localRef)) {
      failures.push({
        kind: 'local-branch-exists',
        message: `The branch ${branch} already exists locally.`,
        tip: await branchTip(gitDir, localRef, base),
      })
    }

    const remoteRef = `refs/remotes/${remote}/${branch}`
    if (await refExists(gitDir, remoteRef)) {
      failures.push({
        kind: 'remote-branch-exists',
        message: `The branch ${branch} already exists on ${remote}.`,
        tip: await branchTip(gitDir, remoteRef, base),
      })
    }
  }

  if (failures.length > 0) {
    return { ok: false, failures }
  }
  return { ok: true, plan: { projectRoot, worktreePath, branch, base } }
}
