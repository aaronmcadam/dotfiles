# git-create-worktree: PRD for the rewrite

The rewrite replaces `bin/bin/git-create-worktree` (bash) with a TypeScript tool. The `gwc` fish function stays as it is: it runs the tool and `cd`s into the path the tool prints.

## Why rewrite

These are the problems seen on 2026-11-26 while creating `fe-sentry-session-replay`:

- **Hidden output.** Every step's output went to `/dev/null` behind a spinner. A `git push` waited on SSH for minutes with nothing on screen to say why.
- **Silent reuse of an old branch.** A local branch with the same name, from 15 Sep, was reused without a word. Its history was unrelated to today's `origin/main`, so the push tried to upload about 1,500 commits.
- **Location depended on the current folder.** Running from inside `main/` nested the new worktree there. This is now fixed in the bash script and the fix needs to carry over.
- **Concurrent runs.** Two runs pushed the same branch at the same time, and nothing stopped the second. The existing-branch precondition in Now stops the second run.
- **No account after a failure.** When a step failed, the script didn't say what it had already created or how to undo it.

## Contract with `gwc`

- On success, stdout carries one line: the absolute worktree path. Everything else goes to stderr.
- On failure, the exit code is non-zero and stdout is empty, so `gwc` doesn't `cd`.
- `gwc` checks the path isn't empty before it `cd`s, because `--help` exits successfully with nothing on stdout.

## Now

### Location

- [x] The worktree is created in the project root: the folder above the shared `.git` folder (`git rev-parse --path-format=absolute --git-common-dir`). This holds wherever the tool is run from, including inside another worktree.
- [x] The folder name is the branch name's last `/` segment, as it is now. `feat/X` creates the folder `X`, `aaron/CS-1/add-thing` creates `add-thing`, and `X` creates `X`. The branch keeps its full name.
- [x] Two branches whose last segments match, such as `feat/X` and `fix/X`, would share a folder. The "target folder doesn't exist" precondition stops the second one.

### Preflight

Preflight runs before anything is created: the preconditions, plus a fetch so the branch preconditions see the remote as it is now.

- [x] All preconditions are checked first. Nothing is created until every one is met.
- [x] When several preconditions are unmet, the tool reports all of them together.
- [x] The current folder is inside a git repository.
- [x] The repository is a bare repository with worktrees beside it: the shared `.git` folder has `core.bare = true`. An ordinary clone is refused, because the tool would create the worktree inside the clone.
- [x] The remote has a fetch line for its branches (`+refs/heads/*:refs/remotes/<remote>/*`). A fresh bare clone has none, so a fetch wouldn't update the remote branches and the remote-branch precondition would miss some. The tool doesn't edit git config: it shows the `git config --add` command that adds the line.
- [x] The remote is fetched after the two repository preconditions above and before the branch preconditions below, so those see branches pushed since the last fetch. Fetching only updates the local copy of the remote's branches, so it creates nothing to undo.
- [x] The branch name is valid (`git check-ref-format --branch`).
- [x] The base exists. A mistyped `-B` is reported with the other unmet preconditions, before anything is created. The branch details below are only worked out when it does, because they count commits against the base.
- [x] The target folder doesn't exist.
- [x] If the branch exists locally, the tool stops. It shows the tip commit (hash, date, subject), how far it is ahead of and behind the base, and whether it shares any history with the base.
- [x] If the branch exists on the remote, the tool stops and shows the same details.
- [x] Both cases fail loudly, and no flag lets the tool continue. Delete or rename the branch first.

### Steps

The steps run in this order.

- [x] Create the branch from the base (default `<remote>/<trunk>`) and add the worktree.
- [x] Push the branch and set its upstream, unless `-N/--no-create-upstream`.
- [x] Install dependencies (detected from the lockfile, or `install_cmd`).
- [x] Run the `bootstrap` script if `package.json` has one.
- [x] Run `post_setup` if it's configured.

### Feedback

- [x] Each step shows its name, a spinner and the time it took.
- [x] While a step runs, one line shows its label, a live elapsed time and its latest output line in grey. On success that becomes the label and duration; on failure the full output is printed. (Changed on 2026-11-26 from the last five lines, so every step gets a live timer: Clack's task log can't update its title.)
- [x] Network steps say what they're waiting on, for example "Pushing to git.cobbleweb.co.uk:1337", with time elapsed and "Ctrl-C to stop".
- [x] Network steps have no time limit. Ctrl-C stops the run, and the failure summary below applies.
- [x] The full output of every step is also written to a log file, and the path is printed on failure. Log files go in `/tmp/git-create-worktree/<date>-<folder>.log`: outside the repository, and cleared on reboot.
- [x] At the end, a summary shows the path, the branch, the base commit, the upstream, and the total time.
- [x] `-v/--verbose` shows every output line of each step when it finishes, instead of only its latest line while it runs.

### Failure

- [x] The tool lists what it has already created (branch, worktree, remote branch) and prints the exact commands to undo each one.
- [x] The tool doesn't run the undo itself.
- [x] When post-setup ran, the summary says so and names its command, because it may have created files outside the worktree (sharewise's creates `specs/<branch>`) that the undo commands don't cover.
- [ ] Ctrl-C stops the running command, prints the same summary, and exits with code 130, the usual code for a run stopped with Ctrl-C. Works when stderr isn't a terminal (the tests); in a real terminal it doesn't yet, see "Ctrl-C in a terminal" under Later.

### Configuration

- [x] `.worktreerc` in the project root keeps its current keys and defaults: `trunk` (`main`), `remote` (`origin`), `prefix` (`$(git config github.user)/`), `install_cmd` (detected), `post_setup` (none).
- [x] `.worktreerc` is read as plain `KEY=value` lines. Quotes around a value are removed, and nothing is expanded: no `$VAR`, `~` or `$(…)`. Every `.worktreerc` in use on 2026-11-26 holds plain values only.
- [x] Flags keep their current names: `-b/--branch`, `-B/--base`, `-p/--prefix`, `-N/--no-create-upstream`, `-v/--verbose`.

### Test gaps

Found on 2026-11-26 by comparing the code with the tests. Each covers code that already exists, so it passes straight away; the matching code is broken briefly to see it fail.

- [x] `.worktreerc` keys `trunk=`, `remote=` and `prefix=` are used. The infrastructure repositories rely on `trunk=master`.
- [x] Without `-p` or a `prefix=`, the prefix comes from `git config github.user`.
- [x] `.worktreerc` parsing skips comment lines and lines without `=`, and removes single quotes as well as double quotes.
- [x] Through the command line, `-p` and a positional name give the prefixed branch and the plain folder name.
- [x] When the push fails, the undo list leaves out the remote branch.
- [x] When the bootstrap script fails, the run stops at the bootstrap step and lists the branch and worktree.
- [x] When the base doesn't exist, the branch preconditions are skipped rather than reported against a missing base.
- [x] An invalid branch name skips the branch preconditions. No test: no branch can exist with an invalid name, so skipping the check can't be seen from outside; removing the guard changes no result.
- [x] Bootstrap runs with the detected package manager: `pnpm run bootstrap`, `yarn run bootstrap`, `bun run bootstrap`.

### Tidy-up after the test gaps

- [x] `createWorktree` passes the project it found into `checkPreconditions`, instead of `checkPreconditions` finding it a second time.

Checked by hand only, by decision: the Clack drawing, what `-v` shows, colour with stdout captured, `gwc.fish`'s empty-path check, the `~/bin` wrapper, and the stow ignore file. Ctrl-C in a real terminal is under Later.

## Next

- **`gwc.config.ts` in place of `.worktreerc`.** A TypeScript config in the project root, beside `.git`, modelled on Sentry's `oxlint.config.ts`: `export default defineConfig({ ... })`, with plain code allowed inside. Node 26 imports a `.ts` file directly, so loading it needs no build step.
  - `defineConfig` comes from the tool and only adds types. The project root has no `node_modules` with the tool in it, so the config imports it by absolute path (`/Users/aaron/dotfiles/bin/git-create-worktree/src/config.ts`). That is machine-specific, which is fine because the project root isn't in git.
  - Hooks such as `postSetup({ worktreePath, branch, projectRoot, step, created })` replace the `post_setup` shell command.
  - `step(label, fn)` draws each part of a hook as its own step, with a spinner, live timer and log entry, instead of one opaque post-setup step.
  - `created(item)` lets a hook report what it made, such as `specs/<branch>`, so the failure summary lists it with its own undo command. This replaces the "post-setup may have created files" warning.
  - A shared base file, such as `cobbleweb/gwc.base.ts`, holds helpers that several projects use (copy env files from `../main`, link the specs folder), and each project's config spreads it in, as Sentry's config does with `...base` from `oxlint.base.ts`.
  - `post-worktree-setup.sh` moves into sharewise's `gwc.config.ts` as hook steps.
  - The three `.worktreerc` files in use (sharewise, infrastructure, infrastructure-utilities) are migrated, or the tool reads both formats for a while.
  - The steps become a list, each with its label, command and what it creates, run by one loop that records created items and stops on failure. Hook steps join the same list. This replaces the six repeated `if (!ok) return failed(step)` blocks in `createWorktree`; doing it here means the structure is designed once, around what hooks need. Revisit sooner if a change before the config work is awkward because of those blocks.
  - The tool's help name changes from `git-create-worktree` to `gwc`, to match the config file and the command that is typed.
- **Fewer hand-written shell pieces.** Two separate needs:
  - *Changing folder after the run.* A program can't change its parent shell's folder, so some shell function is always needed for the `cd`. What can go is the hand-written `gwc.fish`: the tool can print its own shell function, the way zoxide and starship do, so `config.fish` holds one line such as `git-create-worktree init fish | source`, and the function stays in step with the tool.
  - *Putting the command on the PATH without publishing to npm.* The `~/bin` wrapper already does this. `pnpm link --global` from the package folder is the npm-style alternative, with no publishing, but it ties the command to whichever Node pnpm's global folder uses.
  - *Both from one line.* `config.fish` calls the tool by its full path, and what it prints adds the tool to the PATH and defines `gwc`, replacing both the `~/bin` wrapper and `gwc.fish`: `~/dotfiles/bin/git-create-worktree/bin/gwc init fish | source`, printing `fish_add_path …` and the function.
  - *Cost:* that runs Node on every new shell, about 50–100ms. zoxide and starship are compiled, so they don't pay it. The usual fix is to write the output to a file once and `source` the file, regenerating it when the tool changes.
- **A clear error on an old Node.** A version check at the start of `cli.ts` that names the Node it found and the version it needs, instead of the syntax error an older Node gives on `.ts` files.
- **A cleanup command for a stopped run.** For example `gwc clean <name>`: removes the worktree, its local branch and its remote branch, the same things the failure summary lists. It works even when the run ended without a summary, as with a Ctrl-C in a terminal today, because each step records what it created to a state file as it goes (for example in the shared `.git` folder), and the cleanup command reads that file. Deleting the remote branch reaches GitLab, so the command shows what it will delete and asks first. With `gwc.config.ts`, hooks that reported items with `created()` get cleaned up too.
- **Automatic undo.** On failure, the tool runs the undo commands itself, once the printed commands have proved right in use.

## Later

- **A command-runner port, for timing cases only.** A consideration, not a plan. `runStep` is the one place commands run, so it could become an interface with a fake for situations real tools can't produce cheaply: a push that hangs, an install that takes minutes, Ctrl-C at an exact moment. Real git stays the default for every other test: on 2026-11-26 it caught three bugs a fake would have encoded as assumptions (`rev-parse` printing the name when it fails, `worktree add -b` tracking its base, a `grep` pattern reading `*` as a wildcard). The suite already keeps the environment out with `GIT_CONFIG_GLOBAL=/dev/null` and temporary repositories, and runs in about 3.5 seconds. The natural moment is the steps-list refactor under Next.
- **Ctrl-C in a terminal.** Clack's spinner switches the keyboard to raw mode when it starts (its `block()` call), so Ctrl-C arrives as a keypress and Clack runs `process.exit(0)`: no summary, exit code 0, and the running command isn't signalled. Seen on 2026-11-26 with `gwc gwc-final-check`. The fix is one line after each `spinner.start()`: `process.stdin.setRawMode(false)` when stdin is a terminal, which keeps Ctrl-C a signal for the tool's handler. The cost is that keys typed during a run echo on screen. Left for later because cancelling is rare. The automated Ctrl-C tests miss this because they run without a terminal.
- **Setup command for new repositories.** A one-time command, for example `git-init-worktree-repo <url>`, that sets up the layout `gwc` expects, replacing the steps kept in shell history (used for 9 repositories, from sharewise to nestify): create a folder named after the repository, run `git clone --bare <url> .git`, add the fetch line `+refs/heads/*:refs/remotes/origin/*` with an exact-match check, fetch, find the trunk from the remote's default branch (`git ls-remote --symref origin HEAD`), add the trunk worktree, and write `.worktreerc` with `trunk=` when the trunk isn't `main`. `gwc` keeps refusing when the fetch line is missing, and its message points at this command.
- **Add the fetch line during `gwc`.** The alternative to the setup command: when the line is missing, `gwc` adds it as a visible step, with an exact-match check. Simpler to reach, but `gwc` would edit git config; the old script's pattern check is how sharewise collected 267 copies of the line.
- **Lock against concurrent runs.** A lock in the shared `.git` folder that records the running process ID, so a second run stops at once. Left out because the existing-branch precondition stops a second run of the same branch, git refuses a second `git worktree add -b` for a branch that now exists, and runs for different branches only share the fetch, which git locks itself. Add it if concurrent runs cause failures those don't catch. It then needs a rule for a lock left by a process that has gone.
- **Network time limit.** A time limit on fetch and push. Add it if stopping by hand with Ctrl-C proves painful.
- **q to quit.** Pressing q stops the run, the same as Ctrl-C. It needs the terminal in raw mode, where Ctrl-C arrives as a key rather than a signal and must be handled by hand, and it competes with prompts such as an SSH passphrase. Worth it only if the "Ctrl-C to stop" hint isn't enough.

## Out of scope

- Interactive prompts. Choices are made with flags.
- Deleting worktrees, other than a stopped run's leftovers (see the cleanup command under Next).
- Git hooks. Husky isn't used locally (`HUSKY=0` in `config.fish`), so the tool neither reads nor sets `core.hooksPath`.

## Technical approach

- TypeScript, run directly by Node 26 (type stripping, no build step).
- `@clack/prompts` 1.9 for output: `spinner`, `log`, and `taskLog`, which streams a subprocess's output and clears it on success.
- `picocolors` for colour.
- `commander` for flags: generated `--help`, errors for unknown flags, no dependencies.
- Steps report what happens (step started, output line, step finished with its duration, step failed) to a reporter. Tests use a reporter that records events; the real one draws them with Clack and is checked by hand. Revisit if bugs keep turning up in the Clack layer.
- `tinyexec` to run git and pnpm. It has no dependencies, Vitest and Changesets use it, and it yields output line by line (`for await (const line of proc)`), which feeds `taskLog`.
- Vitest, with each requirement in Now covered by tests. Tests run real git in temporary folders: a bare repository with worktrees, and a second bare repository as `origin`.

## Where the tool lives

- The source lives in `dotfiles/bin/git-create-worktree/`. `install.sh` runs `stow */`, which would link that folder into `~`, so `bin/.stow-local-ignore` excludes it. That file replaces stow's built-in ignore list, so it repeats the built-in patterns too.
- A small wrapper at `bin/bin/git-create-worktree` stays stowed into `~/bin`. It runs `node` from the PATH: no asdf path is written into it. In a repo that pins an older Node, that older Node runs the tool; running `.ts` directly needs Node 22.18 or newer.
- `bin/.stow-local-ignore` lists `^/git-create-worktree`, so `stow */` links only the wrapper. Without it, a dry run of stow links the whole package into `~`, `node_modules` included.
- `git create-worktree --help` opens git's manual page lookup, because git intercepts `--help` for subcommands. `git create-worktree -h` and `git-create-worktree --help` show the tool's help.
- This PRD lives in `specs/git-create-worktree/` (moved from the dotfiles root on 2026-12-04). `specs/.stow-local-ignore` ignores everything in `specs/`, so `stow */` links nothing from it into `~`.
