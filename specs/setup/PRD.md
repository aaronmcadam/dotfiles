# Setup tool

Replace `install.sh` with a short bash bootstrap that hands over to a tested TypeScript setup tool, built the way `git-create-worktree` (the tool behind `gwc`) was rebuilt. Along the way, chezmoi replaces stow for linking dotfiles and mise replaces asdf for language versions. Written 2026-12-04, from an audit of these dotfiles the same day. The work happens on the `modernise` branch, in a separate plain clone at `~/dotfiles-modernise`; `~/dotfiles` stays on `main`, with stow's links live, until the cutover.

## Why

Problems seen with `install.sh`, each found in use or in the 2026-12-04 audit:

- **Commenting out steps across a shell change.** On a fresh Mac, steps that need fish got commented out, then re-enabled after opening a new terminal. The cause is in the script, not the shell: it never puts Homebrew on its own `PATH` after installing it, so `brew`, `$(which fish)` and `fish -c` fail in the same run (`chsh -s ""`, Fisher not installed). A new terminal hides this because its startup files add Homebrew.
- **Drift nobody saw.** `~/.config/fish/config.fish` had become a real file instead of a link (the pnpm installer rewrote it on 2026-11-06), so `stow */` stopped with a conflict. It was found by hand, months later. Nothing reports whether this machine still matches the repo.
- **Re-running wasn't safe.** `install_fish` copied the example over `config.local.fish` every run, overwriting its secrets (fixed 2026-12-04). Fish is added to `/etc/shells` whenever the login shell isn't fish, even when it's already listed.
- **Fragile to run.** Paths are relative to the repo root, there's no `set -e`, so `all` carries on after a failed step, and the order steps depend on (stow before `asdf install`, brew before fish) isn't written down. Every run does `brew update` and a full `brew bundle`.
- **Incomplete.** No step installs pnpm (the `get.pnpm.io` script was run by hand) or the `git-create-worktree` dependencies, so `gwc` fails on a fresh machine. `dnsmasq` isn't part of `all`. Creating an SSH key is a comment.
- **Leftovers nobody checks.** `rustup` sat in the Brewfile with no toolchain installed and no use in shell history; `.tool-versions` pinned rust while `install.sh` never added the asdf plugin (both fixed 2026-12-04).

## Goals

- One run sets up a fresh Mac: no commenting out, no restarting the terminal part-way. The only interruptions are password prompts.
- `check` reports what's missing or has drifted, and changes nothing.
- Running it again is safe and only does what's missing.
- Every step shows what it's doing; slow steps say what they're waiting on.

## Decisions

### The tool

- **TypeScript, like `gwc`** (2026-12-04). Complex CLIs are easier to write and test in TypeScript, and the `gwc` rewrite worked out the method.
- **Packages, like `gwc`** (Aaron, 2026-12-04): wants the same polished experience as `gwc`. Commander, Clack, picocolors and tinyexec, not only Node's built-ins.
- **Builds on what `gwc` proved, not on its structure** (Aaron, 2026-12-04: `gwc` proved that a test-driven TypeScript CLI works; where there's a clearer way, do it here; share the approach, not the source code). `gwc` proved a test-driven TypeScript CLI works and taught the lessons below; this tool takes those lessons forward and does things differently where there's a clearer way. Each tool keeps its own source.
- **oxlint and oxfmt at the root** (Aaron, 2026-12-04: asked to add oxlint and oxfmt, and to format the markdown too, to see how oxfmt handles it). `pnpm lint`, `pnpm format`, `pnpm format:check`, from the catalog. `.oxfmtrc.json` keeps the existing style (single quotes, no semicolons, width 100: the width that changed the fewest files) and ignores `home/` (files tools write, such as `lazy-lock.json`) and the exports. Markdown is formatted: oxfmt aligns tables and writes emphasis as `_word_`, and leaves prose wrapping alone.
- **Ports and adapters for reading the system** (Aaron, 2026-12-04: proposed ports and adapters, so every check can be tested against a fake system instead of the real Mac). Checks ask a `System` port (run a command, does a path exist, is it a link, read a file, does a host resolve); the Mac adapter uses tinyexec, `fs` and `dns`, tests pass a fake with canned answers and run in-process. A few CLI tests keep the Mac adapter and real chezmoi on a fake home, for the wiring. Chosen over fake programs on the `PATH`, because it also covers the DNS lookup and needs no path options. An experiment: revisit if the fake adapter grows logic of its own (parsing commands to decide what to answer).
- **Real-tool issues: a debug flag and a smoke script** (Aaron, 2026-12-04: with the real tools faked in tests, suggested a smoke script and a debug flag to catch real-tool problems at the cutover). Fakes can't notice a tool changing its output, so: `setup check --debug` wraps the Mac adapter in a logging one that prints every call and its raw result; `pnpm smoke` runs the Mac adapter read-only and checks each tool's output still has the shape the checks parse. Neither is part of `pnpm test`; both first run at the cutover (smoke first, then `check --debug`), and again after a tool upgrade looks suspicious.
- **A pnpm workspace** (Aaron, 2026-12-04: uses pnpm monorepos all the time, so the same layout here). A root `package.json` and `pnpm-workspace.yaml` cover `packages/*`: one `pnpm install`, one lockfile, shared dev tools (TypeScript, Vitest, a base `tsconfig`), `pnpm -r test`, and later a shared reporter as a `workspace:*` dependency. Replaces the earlier plan for the setup tool to use npm and `package-lock.json` because pnpm wouldn't exist yet: the bootstrap now installs pnpm first (pnpm 12 is a native binary; its installer needs no Node).
- **Turborepo runs the tasks** (Aaron, 2026-12-04: prefers Turborepo for running tasks across the monorepo). Root `pnpm test` and `pnpm check-types` run `turbo run test` / `turbo run check-types` (turbo 2.11.13, `turbo.json` at the root), as in his other monorepos. With no build step, turbo mostly orders and caches test and typecheck runs; a repeat run with unchanged inputs replays from cache (`--force` reruns). The task was `typecheck` until 2026-12-04, renamed to `check-types` to match the Turborepo examples.
- **Shared versions through a pnpm catalog** (Aaron, 2026-12-04: the same workspace setup for shared dependencies as in his other monorepos). `pnpm-workspace.yaml` declares each version once under `catalog:`; every `package.json` (root included) writes `"catalog:"`; `catalogMode: prefer` makes `pnpm add` use the catalog. Shared config goes in workspace packages too: a `packages/typescript-config` (and a Vitest config if needed) once `packages/setup` gives it a second user.
- **A bash bootstrap, kept as small as possible** (2026-12-04). It's the only part that runs before Node exists: Xcode Command Line Tools, Homebrew, `eval "$(/opt/homebrew/bin/brew shellenv)"` for its own run, `brew install node`, pnpm's installer, `pnpm install` at the repo root, then hand over to the tool.
- **The tool runs on Homebrew's Node, not mise's** (2026-12-04). mise's Node only exists after `mise install`, which the tool itself runs.
- **The login shell changes last** (2026-12-04). The tool runs as its own process with its own `PATH`, so nothing during the run depends on the login shell, and zsh never needs Homebrew set up. `chsh` only affects new terminals; the run ends with "open a new terminal".
- **chezmoi handles files, the tool handles steps** (2026-12-04). No chezmoi `run_` scripts: they run in order and stop on failure, with no `check`, progress or account after a failure. The tool borrows their best idea: a step that depends on a file (Fisher on `fish_plugins`, `brew bundle` on the Brewfile) records the file's hash and reruns only when it changes.

### Dotfiles

- **chezmoi replaces stow, in symlink mode** (Aaron, 2026-12-04: he wants a modern tool that works properly for him, and the switch is easy to revert). First kept stow for its clearer mental model; changed after comparing. Others weighed and set aside: home-manager (Nix, also replaces the Brewfile and mise), yadm, dotbot, rcm, Dotter, dotdrop, Tuckr. A throwaway trial on the fish files (chezmoi 2.74.2, 2026-12-04) showed:
  - `mode = "symlink"` links plain files back into the source, so Fisher's and Lazy's edits land in the repo, as with stow. `create_`, `modify_` and template files stay real files.
  - In copy mode, `chezmoi diff` after a Fisher edit shows `apply` _removing_ the new line: the reason to use symlink mode.
  - `create_config.local.fish` is written once; later edits survive `apply`.
  - `modify_config.fish` with `# >>> dotfiles` markers keeps pnpm's block and adds its own once, however often `apply` runs.
  - `run_onchange_` with a hash of `fish_plugins` ran once over two applies and again after `fish_plugins` changed.
  - chezmoi refuses to manage files under its own config folder ("is protected"), so tests keep the config outside the fake home.
- **The repo stays at `~/dotfiles`; `home/` mirrors `~`** (2026-12-04). `.chezmoiroot` holds `home`, so only `home/` is applied. Everything else in the repo is tracked but never applied: `specs/`, tool source, and exports imported by hand (Raycast, Stream Deck, Vimium), which stow linked into `~` until now. `specs/.stow-local-ignore` goes. chezmoi's config points `sourceDir` at `~/dotfiles` instead of its default `~/.local/share/chezmoi`.
- **Tool source lives in `packages/<name>/`** (Aaron, 2026-12-04: chose `packages/` after first picking `tools/`: the tools needn't be publishable, and `packages/` signals a TypeScript monorepo). Each package is self-contained (`package.json`, `src/`, tests, lockfile): `packages/git-create-worktree/` moves from `bin/git-create-worktree/`, and the setup tool is `packages/setup/`. Only the wrappers go in `home/bin/`. They form a pnpm workspace (below). Not separate repos. The wrapper is a template, `home/bin/executable_git-create-worktree.tmpl`, that finds `packages/` through `{{ .chezmoi.workingTree }}` (the repo root; `.chezmoi.sourceDir` is `home/`) instead of hard-coding `$HOME/dotfiles` (confirmed 2026-12-04).
- **Fish layout** (done 2026-12-04, carried over). Shared config is `conf.d/main.fish` (tracked). `~/.config/fish/config.fish` is host-only and left to installers such as `pnpm setup`: not managed by chezmoi, so no `modify_` script is needed. `~/.config/fish/config.local.fish` holds this machine's variables and secrets; `create_private_config.local.fish` writes it from the example only when missing, with mode 600, replacing the setup step. (Without `private_`, `chezmoi diff` showed it changing the existing file from 600 to 644.)
- **Secrets stay out of the repo** (2026-12-04). The repo is public. `config.local.fish` and the SSH keys stay host-only files; chezmoi's password-manager templates are a Later idea.

### Tools

- **mise replaces asdf** (Aaron, 2026-12-04): adopt mise in place of asdf. mise reads the existing `.tool-versions` and needs no plugin step, so the plugin-line drift (rust, fixed 2026-12-04) can't recur. Chosen partly for activity: on 2026-12-04 mise had 100+ releases since June to asdf's 2, and 4 open issues to asdf's 155.
- **mise's own config, exact versions** (Aaron, 2026-12-04: migrate to mise's own recommended config rather than keeping asdf's `.tool-versions`, with exact versions pinned so he always knows what he's on). Global versions live in `~/.config/mise/config.toml` (`home/dot_config/mise/config.toml`), mise's recommended global file, not `~/.tool-versions`. Versions stay exact, as today (`node = "26.13.0"`), with `[settings] pin = true` so `mise use -g node@lts` writes the exact version it resolved to. `mise outdated --bump` lists newer releases; `mise upgrade --bump` installs them and rewrites the pins. Aliases such as `lts` are for trying a version in one shell (`mise shell node@lts`), not for the config. `home/dot_tool-versions` stays until the mise step, so asdf keeps working between the cutover and the switch.
- **pnpm from its own installer, not mise** (Aaron, 2026-12-04): `curl -fsSL https://get.pnpm.io | sh -`, as pnpm's website documents. Weighed against mise (which installs pnpm's release binary and needs no shell config edits) and kept: pnpm has changed a lot recently, so install it directly rather than through another tool's plugin, and pnpm is a dependency he updates far more often than the rest: `pnpm self-update` is one command, where mise would mean editing `.tool-versions` each time. The installer writes its `PATH` block to `~/.config/fish/config.fish`, which is why that file stays host-only and unmanaged. The bootstrap runs it when `~/Library/pnpm/bin/pnpm` is missing, then calls pnpm by that full path. To confirm in the spike: `pnpm setup` seems to pick the shell config from `$SHELL`, which is still zsh when the bootstrap runs, so its `PATH` block may land in zsh's config; the tool's pnpm step then checks fish's `config.fish` has it (running `pnpm setup` with `SHELL` set to fish's path if not).
- **The Brewfile stays tracked, at `brew/Brewfile`** (Aaron, 2026-12-04: the Brewfile must be kept, but it needn't be linked into `~`: it's only read when installing). It sits outside `home/`, and the tool runs `brew bundle --file ~/dotfiles/brew/Brewfile`. The `~/Brewfile` link stow made goes: shell history (atuin, checked 2026-12-04) has no `brew bundle` run from `~`, only `cat brew/Brewfile` from the repo.
- **Rust stays** (Aaron, 2026-12-04). `.tool-versions` keeps it, so a fresh run installs a toolchain even though nothing on this machine uses it yet.
- **dnsmasq is set up by default** (Aaron, 2026-12-04). The Brewfile installs it; the default run also configures it: the `.test` line in `dnsmasq.conf`, the service started with `sudo brew services`, and `/etc/resolver/test`. Today's `install.sh` leaves this out of `all`.
- **`install.sh` stays as it is until the rewrite** (Aaron, 2026-12-04: leave the end-to-end test of `install.sh` until the installer is rewritten). After the cutover its `stow` and `asdf` steps are out of date, but nothing runs it: this Mac is cut over by hand (runbook), and the first full install from scratch waits for `bootstrap.sh` and the setup tool.
- **Specs live in `specs/`** (2026-12-04), outside `home/`, so chezmoi never applies them.

## Lessons carried over from `gwc`

Lessons learned on this branch since are in `lessons-report.md`, kept up to date.

From `specs/git-create-worktree/PRD.md`:

- **Hidden output.** Show each step's latest output line and elapsed time, say what network steps are waiting on, keep a full log file and print its path on failure.
- **Silent reuse of existing state.** Unexpected state stops the run and is reported: a real file where a link belongs is the fish incident above. The tool never answers chezmoi's "has changed since chezmoi last wrote it" prompt for you, and never runs `apply --force`.
- **Preconditions first.** Check everything before changing anything, and report every unmet precondition together. This is `check`.
- **An account after a failure.** Say which steps finished, which failed (with output and log path) and which didn't run. Most steps can be run again, so the way out is usually "fix this, run again".
- **A reporter interface.** Steps report events; tests use a recording reporter, the terminal one is checked by hand. Tests run real tools (chezmoi, fish) against a fake home folder in a temporary directory, with chezmoi's config, state and cache outside it (`--source`, `--destination`, `--config`, `--persistent-state`, `--cache`).
- **Same layout as `gwc`.** Source in `packages/setup/`, a small wrapper in `home/bin/`, no build step.

New to this tool:

- **Password prompts.** The Homebrew installer, `sudo` (for `/etc/shells`, dnsmasq) and `chsh` ask for a password. Clack's spinner puts the terminal in raw mode (see the Ctrl-C item in the `gwc` PRD), so a step that may prompt runs without a spinner, with the terminal handed straight to the command.

## Managing complexity

This tool will grow: more steps, password prompts, long-running commands, Ctrl-C, an account after every failure. How it takes on that complexity is a deliberate choice, made here once, not tool by tool as ideas come up.

**The rule: start plain, and add a tool only when its problem shows up** (Aaron, 2026-12-04: Effect, XState and neverthrow are for when things get complex, not an up-front spike). Plain means async functions, hand-written result types and a loop, as in `gwc`. A library comes in when a named sign appears in the code, not in advance; each choice is an experiment with a reason to revisit it.

### What's in place

- **Plain async checks** that return values (`{ step, state, detail }`); nothing throws.
- **One structure: the `System` port** (Decisions: ports and adapters), so checks can be tested without this Mac. Revisit if the fake adapter grows logic of its own.
- **Hand-written results** for outcomes, like `gwc`'s `CreateWorktreeResult`.

### Tools to reach for, and the sign for each

| Sign in the code                                                                                                                                                                            | Reach for  | It doesn't solve                                                                                                                                                                                                                                                   | Report                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| Ctrl-C cleanup of running processes and the terminal gets hard to get right (timing hacks in tests, leftover processes)                                                                     | Effect     | nothing extra needed for results; it covers typed errors too                                                                                                                                                                                                       | `specs/setup/effect-report.md`        |
| The run grows branches: step dependencies, retries, pausing for a password, resuming after a failure                                                                                        | XState     | Ctrl-C cleanup                                                                                                                                                                                                                                                     | `specs/setup/state-machine-report.md` |
| Error handling becomes a pain: try/catch spreading through steps, failure kinds hard to keep track of (Aaron, 2026-12-04: neverthrow is worth considering if error handling becomes a pain) | neverthrow | Ctrl-C cleanup, state                                                                                                                                                                                                                                              | `specs/setup/neverthrow-report.md`    |
| Drawing the task list by hand gets hard: nesting, skip and failure display, rollback, a non-terminal fallback                                                                               | Listr2     | handing the real terminal to `sudo`, `chsh` or the Homebrew installer (undocumented; it takes over stdout), the log file, the failure account. Ctrl-C exits with 127 unless its signal handling is turned off. 12.0 was in beta on 2026-12-04 (a renderer rewrite) | researched 2026-12-04, notes below    |

- **Clack and commander first** (Aaron, 2026-12-04: a task runner is a good idea but not for now; he likes the output and developer experience of Clack and commander, so build with those first and evolve later). The step runner is our own loop with a Clack reporter.
- **Imperative steps first** (Aaron, 2026-12-04: declarative is good in general, but imperative wins for now): one function with the commands written in order, and a small `step()` helper. Declarative steps, one step list for `check` and `setup`, and an event generator are kept for later, each with the sign to revisit: `step-runner-report.md`.
- **What setup keeps goes in `~/.local/state/dotfiles-setup/`** (Aaron, 2026-12-07: use XDG): run logs in `logs/`, one file per run named by date, and the rerun hashes beside them. XDG's state folder is the CLI convention (`gh`, `nvim` and `pnpm` use it here) and matches `~/.config`; macOS's `~/Library/Logs/` (Homebrew's choice) was the alternative. The temp folder was ruled out: macOS clears it at reboot, when a failed run's log is most needed. The runner takes the path as an argument; only the CLI picks the default.
- **One at a time.** They overlap: Effect includes typed errors, so if Effect comes in, neverthrow doesn't. A second library needs its own sign.
- **When a sign appears:** note it here with the code that showed it, spike the tool on that part only, and compare with the plain version before adopting it.

### Sharing and reuse

- **Shared config packages:** `packages/typescript-config` (done 2026-12-04); a Vitest config once a package needs one.
- **Shared code** (`packages/cli-kit/`: reporter, step runner, output) only once both tools are stable and the duplicated parts are clear (Later). Until then each tool keeps its own code (Decisions: builds on what `gwc` proved).

## Plan

Written 2026-12-04, revised the same day for chezmoi and mise, and again for the order: **nothing changes on this Mac until the whole modernisation is built** (Aaron, 2026-12-04: nothing runs on the real Mac until the whole modernisation is done). Everything below happens on the `modernise` branch in `~/dotfiles-modernise`; `~/dotfiles` stays on `main`, with stow and asdf, until the last step. The tool follows the method for lifting a shell script into Node from the `gwc` rewrite, building the read-only `check` first.

```mermaid
flowchart LR
  L[home/ layout] --> M[mise config]
  M --> S[spike: check]
  S --> A[do steps, test-first]
  A --> B[bootstrap.sh]
  B --> C[cutover]
```

1. **Build the `home/` layout** from the stow packages, checked with `chezmoi diff` from the clone against the real `~` (read-only). Done; the old packages are deleted on the branch.
2. **Swap asdf for mise in the config:** mise's activation in `main.fish`, the Brewfile, and `home/dot_tool-versions` and the asdf lines removed. Checked by reading and with the preview; mise isn't run on this Mac yet.
3. **Spike `setup check` only.** One file, inline, no abstractions. Each step answers "is this done?" and the run prints a report. It runs only against fake home folders in temporary directories, not this Mac, until the cutover (Aaron, 2026-12-04), even though it changes nothing. First slice: the home-folder steps (chezmoi config, dotfiles in sync, SSH key, fish in `/etc/shells`, login shell); the system-wide steps follow once the report format feels right.
4. **Add the action steps** (revised 2026-12-07: plain commands, tested by running the whole thing on a fresh Mac; see "Steps as plain commands" under The tool). Originally: **one slice at a time, test-first.** List each slice's tests in plain words, agree them, see them fail, then write the code. Tests run against fake home folders; Homebrew and Xcode steps are checked by hand at the cutover. Then reverse TDD for the spike's code: keep a copy, disable it, write the tests, see them fail, restore it.
5. **Write `bootstrap.sh`** (about 20 lines: Command Line Tools, Homebrew, `brew shellenv`, `brew install node`, pnpm's installer, `pnpm install`, hand over) and replace `install.sh` with it; rewrite the README's install section. `install.sh` is broken on the branch until then, which is fine because nothing runs it.
6. **Cut over, once.** Merge to `main` and run the runbook (Cutover, below) on this Mac, or the finished tool if it covers those steps by then; compare clean-shell snapshots from before and after. The fresh-Mac trial follows when there's a Mac to run it on (Open questions).

## Steps and their checks

Each step's check is what `setup check` reports; since 2026-12-07 the steps don't use the checks (Steps as plain commands, under The tool). `setup` runs Password first, then the steps below in the order given after the table.

| Step                                    | Done when                                                                                                                                                                                      | Asks for a password | Action                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------- |
| Xcode Command Line Tools (bootstrap)    | `xcode-select -p` succeeds                                                                                                                                                                     | yes                 | guarded (bootstrap)               |
| Homebrew (bootstrap)                    | `/opt/homebrew/bin/brew` exists                                                                                                                                                                | yes                 | guarded (bootstrap)               |
| Node (bootstrap)                        | `/opt/homebrew/bin/node` exists                                                                                                                                                                | no                  | guarded (bootstrap)               |
| Brewfile (installs chezmoi, mise, fish) | `brew bundle check` succeeds                                                                                                                                                                   | sometimes           | none                              |
| Neovim                                  | `~/Library/Application Support/bob/nvim-bin/nvim` exists (which release isn't checked: that would mean asking the network for the latest stable)                                               | no                  | none                              |
| chezmoi config                          | `~/.config/chezmoi/chezmoi.toml` sets `sourceDir` and `mode = "symlink"`                                                                                                                       | no                  | guarded                           |
| Dotfiles                                | `chezmoi status` prints nothing                                                                                                                                                                | no                  | none                              |
| Fish in `/etc/shells`                   | the line is present                                                                                                                                                                            | yes                 | guarded                           |
| Fisher plugins                          | `fisher list` matches `fish_plugins`                                                                                                                                                           | no                  | none                              |
| mise tools                              | mise lists no missing tools (command from mise's docs; confirmed by the smoke script)                                                                                                          | no                  | none                              |
| pnpm (bootstrap)                        | `~/Library/pnpm/bin/pnpm` exists; fish's `config.fish` has its `PATH` block                                                                                                                    | no                  | guarded (bootstrap)               |
| Workspace dependencies (bootstrap)      | `pnpm --config.verify-deps-before-run=error run verify-deps` exits 0 (`verify-deps` is a root script; pnpm checks `node_modules` against the lockfile before running it, and installs nothing) | no                  | none (bootstrap)                  |
| dnsmasq                                 | `/etc/resolver/test` exists, `dnsmasq.conf` has `address=/.test/127.0.0.1`, `demo.test` resolves                                                                                               | yes                 | each part guarded; restart always |
| SSH key                                 | `~/.ssh/id_ed25519` exists, in a real folder                                                                                                                                                   | passphrase          | guarded                           |
| Login shell (last)                      | `dscl . -read ~ UserShell` shows fish                                                                                                                                                          | yes                 | none                              |

**Action** (revised 2026-12-07): _guarded_ means an inline `if` in the step skips it when its result is already there, because the action isn't safe to repeat (appending to `/etc/shells`) or a person has to answer it (the SSH key). _None_ means the command runs every time, because the tool itself skips what's done (`brew bundle`, `chezmoi apply`, `mise install`, `fisher update`, `bob use stable`) or repeating it is harmless (`sudo chsh`). Originally (Aaron, 2026-12-04, after asking whether checks are needed at all) the checks guarded the slow and password steps too; `Password` up front made that unnecessary.

**Order in `setup`** (2026-12-07, for Aaron's goal of typing the password once and walking away): Password, SSH key, Brewfile, Neovim, chezmoi config, Dotfiles, mise tools, Fisher plugins, Fish in shells list, dnsmasq, Login shell. Both prompts come first (the password, then the key's passphrase); the login shell stays last but uses `sudo chsh`, so the cached password covers it. pnpm and the workspace dependencies are the bootstrap's: `setup` can't start without them, so it only checks them.

`config.local.fish` has no step of its own any more: `chezmoi apply` creates it.

## Now

### `home/` layout

- [x] `.chezmoiroot` holds `home`; every stow package's files are copied into `home/` with chezmoi's names (2026-12-04): `fish`, the plain `~/.config` packages (nvim, aerospace, atuin, ghostty, lazygit, starship, zellij; opencode and tig removed as unused), `claude` (own commands and `CLAUDE.md`; third-party skills deleted, since they're installed on the host), `git`, `zsh`, `ssh` and `bin`. The preview shows every stow link becoming a chezmoi link, plus the new mise config, and nothing else.
- [x] Exports imported by hand (Raycast, Stream Deck, Vimium) and the Brewfile stay outside `home/`. Today they're linked into `~` (`~/latest.rayconfig`, `~/Brewfile`, …); after the cutover they aren't.
- [x] `create_private_config.local.fish` from `config.local.example.fish` (2026-12-04).
- [x] `home/bin/executable_git-trunk` (a copy) and `home/bin/executable_git-create-worktree.tmpl`; `bin/git-create-worktree/` moved to `packages/git-create-worktree/` (2026-12-04). Executable and template files are real copies even in symlink mode, so an edit to a wrapper needs `chezmoi apply`.
- [x] `home/private_dot_ssh/config` (2026-12-04). The preview shows `~/.ssh` changing from a link (`dotfiles/ssh/.ssh`) to a real folder with mode 700.
- [x] `~/bin` is also a whole-folder link into `~/dotfiles` today (stow folded it); the preview shows it becoming a real folder. Until `stow -D` removes the link, the preview reads `~/bin/git-trunk` through it and reports no change for that file, so the preview is only exact after unstowing.
- [x] `fish_variables` and other files tools write (ignored in git today) stay out of `home/`.
- [ ] chezmoi config: `sourceDir` = `~/dotfiles`, `mode = "symlink"`. Written by hand in the runbook; the tool writes it later.

### Cutover

The runbook below is the cutover, the plan's last step. Before it: the whole branch is complete (layout, mise, the tool, the bootstrap) and green, and the old stow packages are deleted _on the branch_ (the cleanup commit), because `stow -D` runs from `~/dotfiles` while it's still on `main`, before the merge.

- [x] Cleanup on `modernise` (2026-12-04): the old stow packages, `.stowrc`, `specs/.stow-local-ignore` and `home/.stow-local-ignore` deleted after checking all 80 tracked files had identical copies in `home/` (the `gwc` wrapper is the template); `.gitignore` tidied (the `ssh` lines, since `ssh/!config` was never valid negation, and the old `config.local.fish` path).
- [ ] Re-copy `fish_plugins` and `lazy-lock.json` from `~/dotfiles` (`main`) into `home/` just before merging: Fisher and Lazy write to the old copies until the cutover.
- [x] README: the stow recipes became chezmoi ones (2026-12-04).
- [ ] Run the runbook; tick each step.

#### Runbook

Run in a terminal that's already open: between steps 2 and 7, new shells start without fish config. Each `git` command still needs its own go-ahead when Claude runs it.

**The plan, once the script is ready** (Aaron, 2026-12-07): remove asdf by hand, then run the installer (this runbook, which runs it at step 7). Removing asdf isn't automated: it's a one-off for this Mac, and a fresh Mac never has asdf, so a `setup` step for it would only ever run once.

**Before step 0: remove asdf.** It came from Homebrew (0.20.2 on 2026-12-07) and keeps its plugins and versions in `~/.asdf`. `~/.tool-versions` is a stow link into `asdf/`, so step 2 removes it. Until step 7 there's no Node or Go on `PATH`; the bootstrap installs Homebrew's `node` to run `setup`, and the mise tools step installs the pinned versions. `main`'s fish config still mentions asdf, but its lines are guarded (`test -f`, and `fish_add_path` skips missing folders), so nothing breaks.

```bash
brew uninstall asdf
rm -rf ~/.asdf
```

0. **Check chezmoi is installed** (it has been since 2026-12-04; step 6 needs it before `setup` runs). The Brewfile step installs mise and the rest.

   ```bash
   chezmoi --version
   ```

1. **Snapshot the shell before.**

   ```bash
   mkdir -p ~/cutover
   env -i HOME=$HOME USER=$USER TERM=$TERM PATH=/usr/bin:/bin:/usr/sbin:/sbin /opt/homebrew/bin/fish -i -c 'printf "%s\n" $PATH; set --names --export; abbr --show; functions --names' > ~/cutover/before.txt
   ```

2. **Remove stow's links**, from `~/dotfiles` on `main`. This also removes the `~/.ssh` and `~/bin` folder links.

   ```bash
   cd ~/dotfiles && stow -D */
   ```

   Check: `ls -la ~/.config/fish ~/.ssh ~/bin` shows no links into `dotfiles`, and `~/.ssh` and `~/bin` are gone.

3. **Give the SSH keys a real home.** Not `agent/`: it holds ssh-agent sockets, recreated on their own.

   ```bash
   mkdir -m 700 ~/.ssh
   mv ~/dotfiles/ssh/.ssh/id_ed25519 ~/dotfiles/ssh/.ssh/id_ed25519.pub ~/dotfiles/ssh/.ssh/known_hosts ~/dotfiles/ssh/.ssh/known_hosts.old ~/.ssh/
   ssh -T git@github.com
   ```

   Check: GitHub answers "You've successfully authenticated". **Stop here if it doesn't**, and take the way back.

4. **Bring in the branch.** Merge `modernise` into `main` (on GitHub, or locally), then in `~/dotfiles`:

   ```bash
   git -C ~/dotfiles pull --ff-only
   ```

   Check: `~/dotfiles/home/` exists and the old package folders are gone.

5. **Point chezmoi at the repo.** By hand, so step 6 can show `chezmoi diff`; `setup`'s chezmoi config step then skips.

   ```bash
   mkdir -p ~/.config/chezmoi
   printf 'sourceDir = "%s/dotfiles"\nmode = "symlink"\n' "$HOME" > ~/.config/chezmoi/chezmoi.toml
   ```

6. **Last look.** Read-only.

   ```bash
   chezmoi status
   chezmoi diff | less
   ```

   Expected: an `A` (add) for every managed file, `~/.ssh` and `~/bin` as new folders, the new `~/.config/mise/config.toml`, and nothing for `config.fish`, `config.local.fish` (it exists, so `create_` leaves it) or `fish_variables`.

   Then the whole run, as a dry run. The bootstrap's own steps are real: it installs Homebrew's `node` (there's none yet, with asdf removed) and runs `pnpm install` in the repo. `setup` itself only prints.

   ```bash
   ~/dotfiles/bootstrap.sh --dry-run
   ```

   Expected: SSH key and chezmoi config skipped as already done (steps 3 and 5); `would run:` lines for the other steps, and no failure.

7. **Apply.** The bootstrap hands over to `setup`: type the password once at the start, then it can be left to finish. Its log is under `~/.local/state/dotfiles-setup/logs/`.

   ```bash
   ~/dotfiles/bootstrap.sh
   chezmoi status
   node ~/dotfiles/packages/setup/src/check.ts
   ```

   Check: `setup` ends with "Done.", `chezmoi status` prints nothing, and `setup check` reports every step done. This is the first run checked before and after (Steps as plain commands).

8. **Snapshot after and compare.**

   ```bash
   env -i HOME=$HOME USER=$USER TERM=$TERM PATH=/usr/bin:/bin:/usr/sbin:/sbin /opt/homebrew/bin/fish -i -c 'printf "%s\n" $PATH; set --names --export; abbr --show; functions --names' > ~/cutover/after.txt
   diff ~/cutover/before.txt ~/cutover/after.txt
   ```

   Expected (from diffing `main`'s `conf.d/main.fish` against the branch's, 2026-12-07): the `oc` abbreviation gone (opencode was removed); `ASDF_DIR` gone (asdf's `PATH` entries already went with asdf, before step 1); mise's tool paths and its exported variables in (probably: whether `mise activate` updates `PATH` before the first prompt isn't checked); `PNPM_HOME` and pnpm's `bin` unchanged, since `config.fish` already set them. Anything else: find out why before going on.

9. **Use it.** Open a new terminal; `gwc -h`, `git trunk`, `nvim`, `ssh -T git@github.com` all work. Then delete `~/cutover` and the leftover `~/dotfiles/ssh/` (its `agent/` sockets), and `~/.config/opencode/` if it's no longer wanted.

#### The way back

- **Before step 7:** `git -C ~/dotfiles reset --hard <main before the merge>` (if step 4 ran), move the four SSH files back into `~/dotfiles/ssh/.ssh/` and `rmdir ~/.ssh`, then `cd ~/dotfiles && stow */`.
- **After step 7:** what `setup` installed stays and is harmless with stow back (Homebrew packages and Node, mise's tools, Fisher plugins, Neovim, dnsmasq's config, fish in `/etc/shells`, fish as the login shell, as before). First remove chezmoi's files, keeping `config.local.fish` (it's managed through `create_`, but holds this machine's secrets), then the same as above. Names with spaces (the fish themes) need the newline-to-NUL step:

  ```bash
  chezmoi managed --include=files,symlinks --path-style=absolute | grep -v '/config.local.fish$' | tr '\n' '\0' | xargs -0 rm
  ```

### mise

- [x] Brewfile: `mise` in, `asdf` out; `main.fish`: `mise activate fish` (by Homebrew's full path, after the `PATH` lines) in place of the asdf lines; `home/dot_tool-versions` deleted (2026-12-04).
- [x] `home/dot_config/mise/config.toml` with the exact versions from `.tool-versions` and `pin = true` (2026-12-04).
- [ ] At the cutover: `mise install` installs every tool in the config, and the clean-shell snapshot shows the same versions on `PATH` as asdf's. `~/.asdf` and `brew uninstall asdf` after that.

### The tool

- [ ] `setup check` reports every step in the table: done, missing or drifted. It changes nothing.
- [ ] Spike, first slice (2026-12-04): `packages/setup/src/check.ts`, the five home-folder steps, tried on three fake homes (empty, set up, drifted). Reviewed (Aaron, 2026-12-04: the spike looks fine; more feedback once it runs on the real Mac): the report wording is revisited after the cutover run. Reverse TDD done (2026-12-04): `--json` added for tests; 9 tests in `check.test.ts` (fake homes with `mkdtempDisposableSync`, real chezmoi applied into them) failed with the checks disabled and pass with the spike restored unchanged. They check states and key facts, not wording. They need `chezmoi` on the PATH: installed with Homebrew on 2026-12-04 (binary only, no `~/.config/chezmoi`, so nothing in `~` changed). `packages/setup/turbo.json` adds `home/**` to the setup tests' inputs, so an edit in `home/` reruns them instead of replaying the cache.
- [ ] **Steps as plain commands** (revised plan, 2026-12-07). Aaron felt the tool was overengineered: each step had grown a check in `checks.ts`, a guard calling it, the action, options so tests could swap paths, and a fake test with canned answers, so one line of the old `install.sh` became about 40 lines in three files (Aaron, 2026-12-07). thoughtbot's `laptop` script, which he used to refer to, is the other end: 210 lines of bash, `set -e`, each step a command with an inline guard where needed, no checks, no tests; too simple for him, but its steps are what we lost. The middle ground:
  - **Steps:** each is its command, as in `laptop`. No guard where the tool skips what's done on its own (Brewfile, Dotfiles, mise tools, Fisher plugins); an inline `if` returning `'already done'` where it can't (chezmoi config, SSH key, Fish in shells list, dnsmasq's parts, Login shell). Steps stop calling `checks.ts`.
  - **Kept:** the runner (display, log, stop with an account, one password, Ctrl-C) and its tests; `setup check` and its tests, back to one job: reporting; the `System` adapters (`--debug` needs `loggingSystem`).
  - **Dropped:** most of `steps.test.ts` (canned answers, stand-ins, tests that restate a command), and the per-step options that only existed for tests. Probably slice 7 too: `brew bundle` and `fisher update` already skip what's installed.
  - **Testing the whole run** (Aaron, 2026-12-07: maybe a precondition check and a postcondition check), on a fresh Mac: `setup check` shows gaps (a real "before"), `setup` finishes every step, `setup` again changes nothing (Ansible Molecule's idempotence step), `setup check` shows all done. The same sequence as Chef's Test Kitchen + InSpec (converge, then verify). By hand on this Mac at the cutover.
  - **Order:** this PRD; simplify `steps.ts` and delete the tests that restate commands; a plain `setup` CLI, spiked so it can run (slice 8, polish later); the fresh-Mac test; `bootstrap.sh`; the cutover.
  - [x] Simplify `steps.ts` and trim `steps.test.ts` (2026-12-07): steps no longer call `checks.ts`; "Password" always asks; the chezmoi config step leaves an existing config alone, even a drifted one (`setup check` reports drift); dnsmasq always restarts and Login shell always runs `sudo chsh` (both safe to repeat). `steps.ts` 206 → 172 lines, `steps.test.ts` 342 → 223, 22 → 11 tests.
  - [ ] Plain `setup` CLI. Spike written (2026-12-07): `packages/setup/src/setup.ts`, one inline file: `--debug`, plain lines (no spinner, Clack later), Ctrl-C aborts the run, the log file under `~/.local/state/dotfiles-setup/logs/`, and on failure the steps not run and the log path. Only `--help` and the types checked: it changes the Mac, so it first runs in the VM; reverse TDD after.
  - [ ] A `setup` command on `PATH` (Aaron, 2026-12-08): a wrapper in `home/bin/`, like the other tools', so `setup` and `setup check` work from any folder instead of `node ~/dotfiles/packages/setup/src/check.ts`. Today `setup.ts` and `check.ts` are separate scripts: either the wrapper picks one by its first argument, or `setup.ts` gains a `check` subcommand (simpler to explain; decide when building it). The name is open too: `setup` is generic on `PATH`, so maybe `dotfiles-setup`, or a `dotfiles` command with `setup` and `check` under it, or a short product name of its own (Aaron's example: `az`, though that's the Azure CLI's command; check `type -a <name>` and Homebrew for clashes) (Aaron, 2026-12-08: figure it out later). Check `glossary.md` once it's settled.
  - [x] `setup --dry-run` (2026-12-07; Aaron: or we simply add a dry-run flag, and test for real when the whole thing is converted). `dryRunSystem` wraps the Mac adapter: reads go through, so each step's guard sees the real state; `exec` and `write` are printed (`would run:`, `would write:`) and a command reports success. 3 tests in `system.test.ts`, written first. The run's log goes to a temp folder, so a dry run changes nothing. First run on this Mac (2026-12-07): ran no commands; stopped at SSH key, because `~/.ssh` is still stow's link (the runbook's steps 2 and 3 fix that at the cutover). Left as is: a dry run stops where a real run would. UI niggles wait for Aaron's own test (Aaron, 2026-12-07: we can fix little UI niggles when he actually tests); the first: a dry run still prints "(may ask you something)" for `sudo -v`; the second (cutover run): `brew bundle` prints nothing while it downloads upgrades in parallel (its progress bars need a terminal), so the run looked hung at "Using zoom" for minutes; live elapsed time per step would show it's still working.
  - [ ] Fresh-Mac test: check, setup, setup, check, once the whole thing is converted (Aaron, 2026-12-07). Tart 2.42.0 is installed for it (`brew install openai/tools/tart`, after `brew trust --formula openai/tools/softnet`); no image downloaded yet.
- [ ] **Step runner** (plan 2026-12-04, imperative: `step-runner-report.md`), Clack reporter, each slice test-first:
  - One `setup` function with the steps in order and their commands written out. Each is `await run.step(label, async () => { … })`; skipping is an `if` inside the step returning `'already done'`; a step that can "exit 0 but not be done" checks again at its end with an `if`.
  - `step()` does only: label, elapsed time, latest output line, log file, stop at the first failure, the account (finished / failed / not run). Not conditions, retries, outputs between steps, parallel steps or a config file (towards Terraform or GitHub Actions: directions not taken in this phase, in the report).
  - `System` gains `exec`: streams output lines, takes the abort signal, can hand over the terminal for interactive steps. The fake records calls and returns canned exit codes.
  - A reporter passed into `run` gets events: started, output line, finished, failed, skipped, handing over the terminal. A recording reporter in tests; the Clack reporter checked by hand.
  - Result: `{ ok: true }` or `{ ok: false, reason: 'step-failed' | 'cancelled' }` with the account and the log path.
  - Superseded from slice 5 on by "Steps as plain commands" (2026-12-07): slices 1–4 and 6 done as planned, 5 done plainly, 7 dropped, 8 spiked (`setup.ts`) with Clack still to come.
  - Slices: 1 `step()` and the account (fake); 2 output to reporter and log file; 3 Ctrl-C mid-step (real process); 4 interactive steps, no spinner, terminal handed over; 5 the real steps, one at a time; 6 `sudo` once up front, kept fresh (below); 7 hash-based reruns of Fisher and `brew bundle`; 8 the `setup` CLI and Clack reporter (by hand, at the cutover).
  - `sudo` once up front (slice 6; Aaron, 2026-12-07: add it to the plan): a first step runs `sudo -v` as an interactive command, so the password is asked once, then `sudo -n -v` every minute keeps the cache fresh until the run ends (`-n` never prompts). Why: `/etc/shells`, dnsmasq and maybe the Homebrew installer each run `sudo`, and the cache lasts 5 minutes by default; `brew bundle` can take longer and runs without the terminal, so a cask that needs `sudo` after the cache ran out would prompt under the spinner and look stuck. Which casks need `sudo` isn't known, but the old install script's `brew` runs asked for the password often, which was really annoying because he couldn't leave the install to finish on its own (Aaron, 2026-12-07). The goal: type the password once at the start, then walk away. So `brew bundle` does prompt, and slice 6 no longer waits for slice 5 to show it. It adds a timer to the run.
  - Open: log file location; where the hashes live; which real steps come first (Open questions).
- [x] ~~Every step has a check and an action; running again only does what's missing.~~ Dropped (2026-12-07): steps are plain commands; running again is safe because each tool or inline guard skips what's done.
- [x] Refactor the spike into `checks.ts`, the `System` port and Mac adapter (`system.ts`) and the CLI (`check.ts`); the 9 CLI tests pass unchanged (2026-12-04).
- [x] System-wide checks, test-first with the fake adapter (2026-12-04): Command Line Tools, Homebrew, Node, Brewfile, mise tools (`mise ls --global --missing`), Fisher plugins, pnpm, workspace dependencies (`verify-deps-before-run`), dnsmasq (resolver file, `.test` line, `demo.test` resolves). 15 tests in `checks.system.test.ts` failed against a stub, then pass. `--only home|system` keeps the CLI tests (Mac adapter) off the system-wide checks.
- [x] `--debug` (2026-12-04): `loggingSystem` wraps any `System` and logs each call with its answer (commands with exit code and first output line) on stderr, so `--json` stays clean; 3 tests in `system.test.ts`, written first.
- [x] `pnpm smoke` written (2026-12-04): `shapes.ts` runs each command the checks call and checks its output shape (9 tests in `shapes.test.ts`, written first); `smoke.ts` runs it with the Mac adapter. Not run yet: it reads this Mac.
- [ ] First `pnpm smoke` run, at the cutover, before `setup check --debug`.
- [ ] Each step shows its label, live elapsed time and latest output line; a log file keeps everything and its path is printed on failure.
- [x] After a failure: which steps finished, which failed, which didn't run (2026-12-07: the runner's account; the `setup` CLI prints the steps not run and the log path).
- [x] Steps that may ask for a password run without a spinner, with the terminal handed to the command (2026-12-07: interactive commands, slice 4).
- [x] ~~Fisher and `brew bundle` rerun only when the hash of `fish_plugins` or the Brewfile changed.~~ Dropped with slice 7 (2026-12-07): both already skip what's installed.
- [x] Root `package.json` (`packageManager: pnpm@12.18.0`, `test` and `typecheck` run across packages) and `pnpm-workspace.yaml` for `packages/*`; `packages/git-create-worktree/` joined with its lockfile moved to the root, every locked version unchanged; `pnpm typecheck` passes and `pnpm test` runs 91 tests green from the root (2026-12-04).
- [x] Turborepo for root tasks: `turbo.json` with `test` and `typecheck`; first run green, second run a full cache hit (5 ms) (2026-12-04).
- [x] pnpm catalog for every dependency, `catalogMode: prefer`; locked versions unchanged, typecheck and 91 tests green without cache (2026-12-04).
- [x] `packages/typescript-config` (2026-12-04): `base.json`, which both packages' `tsconfig.json` extend (`workspace:*`); effective config (`tsc --showConfig`) unchanged in both. No Vitest config to share: neither package has one. turbo didn't rerun typecheck after a `base.json` edit; a transit node (`typecheck` depends on `transit`, Turborepo's documented pattern) fixes it (`specs/setup/turborepo-report.md`).
- [x] `bootstrap.sh` (2026-12-07): Command Line Tools (stops and asks for a rerun, since its installer is a dialog), clone into `~/dotfiles` over https when run with `curl`, Homebrew, `brew shellenv`, `brew install node`, pnpm's installer, `pnpm install --frozen-lockfile`, then `exec` the `setup` CLI with its arguments. No log of its own: it's short and its output stays on screen (Aaron, 2026-12-07: he trusts his own bash scripts, so a `curl | bash` one-liner is fine). `shellcheck` clean. Not run on this Mac: there's no Homebrew `node` here (Node comes from asdf until the cutover), so it would install one.
- [x] Neovim step (2026-12-07): `bob use stable` after the Brewfile. The old `install.sh` ran it; `setup` had lost it.
- [x] pnpm's `PATH` in the managed fish config (2026-12-07): `PNPM_HOME` and `fish_add_path $PNPM_HOME/bin` in `main.fish`. On a fresh Mac pnpm's installer runs under zsh and writes zsh's config, so fish wouldn't find pnpm. Checked with a clean-fish snapshot on a fake home with the managed config applied (`~` isn't on chezmoi until the cutover): the only difference is pnpm's `bin` on `PATH` and `PNPM_HOME` exported.

## Next

- [ ] The step runner, plain first, `gwc`-style; Effect, XState or neverthrow only on their sign (Managing complexity).
- [ ] The fresh-Mac trial (Open questions).
- [x] `install.sh` replaced by `bootstrap.sh`; README install section rewritten (2026-12-07).
- [ ] Turborepo follow-ups and open decisions (`specs/setup/turborepo-report.md`): check how the open-source SaaS reference repos use it. Done 2026-12-04: Turborepo cloned into the references folder; shared packages scoped as `@repo/…`; `typecheck` renamed to `check-types` (Aaron, 2026-12-04: switched to `check-types`, matching the Turborepo examples, just to try it).

## Later

- **atuin replaces its config link** (Aaron, 2026-12-07: atuin sometimes overwrites the symlink; keep it for later). Seen at the cutover: `stow -D` removed the link and atuin wrote a fresh default `~/.config/atuin/config.toml` the same minute (same settings, newer comments); fixed for the cutover by putting the link back by hand. Options: keep the link and follow the README recipe each time (`setup`'s Dotfiles step stops on it); make it a real copy (`private_config.toml`, mode 600 like atuin's own), so a rewrite only shows up if the content changes (recommended); or give the file to atuin with `chezmoi forget` (a fresh Mac then lacks `enter_accept = true` and `records = true`).
- **A pre and post check per step** (Aaron, 2026-12-07: an idea for later; get something working first, then consider it). Each step as data, `{ label, check, action }`: the runner skips the step when its check says done, runs the action, then checks again and fails with the check's detail if it still isn't done (Ansible's and Puppet's resource model). Gains: one definition of "done" per step instead of an inline guard that repeats part of the check, a post-check on every step, and `setup` and `setup check` agreeing by construction. Costs: steps depend on the checks again (a wrong check silently skips a step), testing through `setup()` needs canned answers for every check's commands again, and some checks don't fit (dnsmasq's DNS lookup right after a restart). Revisit if an inline guard and its check drift apart, or the cutover shows a command exiting 0 without doing its job; the smaller fix then is a post-check on that one step, `step(label, action, { verify: check })`.
- Switch the clone's remote to SSH once the key is on GitHub (`git remote set-url origin git@github.com:aaronmcadam/dotfiles.git`). `bootstrap.sh` clones over https because there's no SSH key yet, and nothing switches it afterwards. A line at the end of the README's install section, or a step (Aaron, 2026-12-07: note it).
- The `curl` one-liner fetches `bootstrap.sh` from `main` and clones `main`, so it works only after the cutover merges `modernise`; until then `main` has no `bootstrap.sh` (Aaron, 2026-12-07: note it).
- Run the fresh-Mac test (check, setup, setup again, check) in CI on a GitHub Actions macOS runner (Aaron, 2026-12-07: add CI for later; a VM comes first). Check first whether macOS runners are free for public repos (unchecked). CI can't answer prompts, so the password and SSH key steps need a way through there.
- Pin Fisher's install script to a release tag instead of its `main` branch: the Fisher plugins step sources it when Fisher is missing, as the old `install.sh` did on every run.
- A shared `packages/cli-kit/` (reporter, step runner, output formatting) that `gwc` and this tool both depend on with `"workspace:*"` (Aaron, 2026-12-04: a shared CLI kit is interesting, but much later). Until then each tool keeps its own code (Decisions); revisit once both tools are stable and the duplicated parts are clear.
- Secrets from a password manager through chezmoi templates, replacing secrets in `config.local.fish`.
- Per-machine templates, if a second Mac (personal and work) needs different config.
- Reimplement the tool in other languages (Go, Rust, Smalltalk, TypeScript again, or whatever else appeals) as small side projects for fun and learning, kept side by side with the TypeScript version to compare and admire (Aaron, 2026-12-04). Each would be its own little project. TypeScript itself could have several takes, one per approach, as sibling packages: the plain one in use, plus `setup-ts-effect`, `setup-ts-xstate` and so on (Aaron, 2026-12-04), each trying a direction from `step-runner-report.md` or the Effect and XState reports. The CLI tests (`check.test.ts`) run the tool from outside and look only at its output and exit code, so the same suite can run against every take, in any language: passing the same tests keeps the comparison fair (Aaron agreed, 2026-12-04). Turborepo can run takes in any language (checked in the Turborepo docs clone, 2026-12-04, `apps/docs/content/docs/guides/`):
  - **Any language, through a `package.json`** (stable, `multi-language.mdx`): each take is a pnpm workspace package whose scripts call its own tools (`"test": "go test ./..."`, `"clojure -X:test"`, `busted` for Lua). The language needs no workspace support of its own; turbo runs the script and caches on the folder's files. It can't see dependencies or lockfiles inside a take, which doesn't matter for one self-contained take per language.
  - **Native workspaces, no `package.json`** (experimental, future flags in `turbo.json`): Go (`experimentalGoWorkspaces`, needs `go.work`), Rust (`experimentalCargoWorkspaces`, a Cargo workspace), Python (`experimentalPythonWorkspaces`, a uv workspace). Only these three; Lua, Lisp and Clojure aren't mentioned. Unchecked: whether turbo 2.11.13 already has these flags, since the docs clone is the latest `main`.

## Open questions

- **Step runner details:** first real steps: the ones fake homes cover fully (chezmoi config, dotfiles, the `/etc/shells` line)?
- **How much to test each step** (Aaron, 2026-12-07: we're starting to overcomplicate everything, probably to be expected with a system like this). Settled the same day: steps become plain commands, and the whole run is tested on a fresh Mac with `setup check` before and after ("Steps as plain commands", under The tool).
- **Password: always ask up front?** Decided (Aaron, 2026-12-07): always ask, and improve it later if need be. The cost is one unneeded prompt on a rerun with nothing to do.
- **Test the Mac adapter, or only the core through the fake?** (Aaron, 2026-12-07: in most ports-and-adapters code he's seen, the real adapter isn't tested; keep this in mind as we go.) Today two Mac adapter tests cover what the fake only imitates and the run depends on: Ctrl-C kills the command, and `interactive` gives it the terminal; both run a harmless `node -e` process. The working rule: no Mac adapter test for plain forwarding. The other way: drop them and check both by hand in slice 8.
- **Should `bootstrap.sh` write its own log?** It runs before Node exists (installing Homebrew and mise), and those failures are worth a log too. If it does, it creates `~/.local/state/dotfiles-setup/logs/` for its own file; `createRun` already creates the folder for `setup`'s (Aaron, 2026-12-07: not sure yet; decide when writing `bootstrap.sh`).
- **How to try it on a fresh Mac?** Now the main test of the steps, not only the bootstrap ("Steps as plain commands"). Decided (Aaron, 2026-12-07): a VM first; GitHub Actions macOS runners not yet, because he doesn't want to pay for them yet. A VM also runs the prompts for real, which CI can't. Tart chosen to try (Aaron, 2026-12-07: no idea, let's see if we can use Tart). Found the same day:
  - **This Mac:** Apple Silicon, macOS 27, 10 cores, 32 GB, 126 GB free; Tart needs Apple Silicon and macOS 13+. None of the Mac's 991 lines of configuration profiles mention virtualisation: no restriction found, which isn't the same as IT's permission.
  - **Images:** `ghcr.io/cirruslabs/macos-tahoe-vanilla` is a plain install with auto-login and nothing added, so it also tests installing Homebrew; `-base` adds Homebrew (about 25 GB). User `admin`, password `admin`.
  - **A trial:** clone the image once, then per run `tart clone` a throwaway copy, `tart run` it, `ssh -t admin@$(tart ip …)` so prompts work, run the bootstrap and `setup`, delete the copy. Repo in via `tart run --dir=name:path` (guest: `/Volumes/My Shared Files/name`).
  - **Licence:** Tart was Fair Source with a 100-core limit that didn't apply to a device used by one person; Cirrus Labs has joined OpenAI, which said it would re-release Tart under a more permissive licence. Check the repo's LICENSE at install.
  - **Not checked yet:** the install command (the README now says `brew install openai/tools/tart`), `tart stop` and `tart delete`, whether clones are copy-on-write, whether `admin` has passwordless sudo.
    Before: Before: while building, fake-home tests cover the rest. A macOS virtual machine (Tart or UTM) is the real test: the hardware supports it, but this Mac is company-managed (MDM), so whether a VM is allowed is a question for IT. Options: ask IT, use a personal Mac, or treat the next new Mac as the trial (bugs then mean "fix, run again"). A new user account was ruled out (2026-12-04): Aaron doesn't think the managed Mac lets him create extra admin accounts, and in any case every round needs `sudo` and a fresh clone, and it shares `/opt/homebrew`, so it doesn't test installing Homebrew.
