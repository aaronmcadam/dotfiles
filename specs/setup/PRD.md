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
- **Packages, like `gwc`** (Aaron, 2026-12-04): "i want the same top class experience". Commander, Clack, picocolors and tinyexec, not only Node's built-ins.
- **The same approach as `gwc`, not its code** (Aaron, 2026-12-04: "i wouldnt suggest we share actual source code i meant approach"). The same libraries, reporter interface, recording reporter in tests and terminal output style; each tool keeps its own source.
- **oxlint and oxfmt at the root** (Aaron, 2026-12-04: "also add oxlint and oxfmt"; "i want the markdown formatted"). `pnpm lint`, `pnpm format`, `pnpm format:check`, from the catalog. `.oxfmtrc.json` keeps the existing style (single quotes, no semicolons, width 100: the width that changed the fewest files) and ignores `home/` (files tools write, such as `lazy-lock.json`) and the exports. Markdown is formatted: oxfmt aligns tables and writes emphasis as `_word_`, and leaves prose wrapping alone.
- **Ports and adapters for reading the machine** (Aaron, 2026-12-04: "or the ports and adapter approach"). Checks ask a `Machine` port (run a command, does a path exist, is it a link, read a file, does a host resolve); the real adapter uses tinyexec, `fs` and `dns`, tests pass a fake with canned answers and run in-process. A few CLI tests keep the real adapter and real chezmoi on a fake home, for the wiring. Chosen over fake programs on the `PATH`, because it also covers the DNS lookup and needs no path options. An experiment: revisit if the fake adapter grows logic of its own (parsing commands to decide what to answer).
- **Real-tool issues: a debug flag and a smoke script** (Aaron, 2026-12-04: "maybe we could have a simple smoke script … or maybe we have a debug flag"). Fakes can't notice a tool changing its output, so: `setup check --debug` wraps the real adapter in a logging one that prints every call and its raw result; `pnpm smoke` runs the real adapter read-only and checks each tool's output still has the shape the checks parse. Neither is part of `pnpm test`; both first run at the cutover (smoke first, then `check --debug`), and again after a tool upgrade looks suspicious.
- **A pnpm workspace** (Aaron, 2026-12-04: "i use pnpm monorepos all the time"). A root `package.json` and `pnpm-workspace.yaml` cover `packages/*`: one `pnpm install`, one lockfile, shared dev tools (TypeScript, Vitest, a base `tsconfig`), `pnpm -r test`, and later a shared reporter as a `workspace:*` dependency. Replaces the earlier plan for the setup tool to use npm and `package-lock.json` because pnpm wouldn't exist yet: the bootstrap now installs pnpm first (pnpm 12 is a native binary; its installer needs no Node).
- **Turborepo runs the tasks** (Aaron, 2026-12-04: "i prefer turborepo for monorepo management … for task running"). Root `pnpm test` and `pnpm typecheck` run `turbo run test` / `turbo run typecheck` (turbo 2.11.13, `turbo.json` at the root), as in his other monorepos. With no build step, turbo mostly orders and caches test and typecheck runs; a repeat run with unchanged inputs replays from cache (`--force` reruns).
- **Shared versions through a pnpm catalog** (Aaron, 2026-12-04: the same workspace setup for shared dependencies as in his other monorepos). `pnpm-workspace.yaml` declares each version once under `catalog:`; every `package.json` (root included) writes `"catalog:"`; `catalogMode: prefer` makes `pnpm add` use the catalog. Shared config goes in workspace packages too: a `packages/typescript-config` (and a Vitest config if needed) once `packages/setup` gives it a second user.
- **A bash bootstrap, kept as small as possible** (2026-12-04). It's the only part that runs before Node exists: Xcode Command Line Tools, Homebrew, `eval "$(/opt/homebrew/bin/brew shellenv)"` for its own run, `brew install node`, pnpm's installer, `pnpm install` at the repo root, then hand over to the tool.
- **The tool runs on Homebrew's Node, not mise's** (2026-12-04). mise's Node only exists after `mise install`, which the tool itself runs.
- **The login shell changes last** (2026-12-04). The tool runs as its own process with its own `PATH`, so nothing during the run depends on the login shell, and zsh never needs Homebrew set up. `chsh` only affects new terminals; the run ends with "open a new terminal".
- **chezmoi handles files, the tool handles steps** (2026-12-04). No chezmoi `run_` scripts: they run in order and stop on failure, with no `check`, progress or account after a failure. The tool borrows their best idea: a step that depends on a file (Fisher on `fish_plugins`, `brew bundle` on the Brewfile) records the file's hash and reruns only when it changes.

### Dotfiles

- **chezmoi replaces stow, in symlink mode** (Aaron, 2026-12-04): "i just want something modern that'd work properly for me … its not hard to revert". First kept stow for its clearer mental model; changed after comparing. Others weighed and set aside: home-manager (Nix, also replaces the Brewfile and mise), yadm, dotbot, rcm, Dotter, dotdrop, Tuckr. A throwaway trial on the fish files (chezmoi 2.74.2, 2026-12-04) showed:
  - `mode = "symlink"` links plain files back into the source, so Fisher's and Lazy's edits land in the repo, as with stow. `create_`, `modify_` and template files stay real files.
  - In copy mode, `chezmoi diff` after a Fisher edit shows `apply` _removing_ the new line: the reason to use symlink mode.
  - `create_config.local.fish` is written once; later edits survive `apply`.
  - `modify_config.fish` with `# >>> dotfiles` markers keeps pnpm's block and adds its own once, however often `apply` runs.
  - `run_onchange_` with a hash of `fish_plugins` ran once over two applies and again after `fish_plugins` changed.
  - chezmoi refuses to manage files under its own config folder ("is protected"), so tests keep the config outside the fake home.
- **The repo stays at `~/dotfiles`; `home/` mirrors `~`** (2026-12-04). `.chezmoiroot` holds `home`, so only `home/` is applied. Everything else in the repo is tracked but never applied: `specs/`, tool source, and exports imported by hand (Raycast, Stream Deck, Vimium), which stow linked into `~` until now. `specs/.stow-local-ignore` goes. chezmoi's config points `sourceDir` at `~/dotfiles` instead of its default `~/.local/share/chezmoi`.
- **Tool source lives in `packages/<name>/`** (Aaron, 2026-12-04: "yeah lets go with packages", after first picking `tools/`; "they dont necessarily need to be publishable"; `packages/` says "this is a typescript project"). Each package is self-contained (`package.json`, `src/`, tests, lockfile): `packages/git-create-worktree/` moves from `bin/git-create-worktree/`, and the setup tool is `packages/setup/`. Only the wrappers go in `home/bin/`. They form a pnpm workspace (below). Not separate repos. The wrapper is a template, `home/bin/executable_git-create-worktree.tmpl`, that finds `packages/` through `{{ .chezmoi.workingTree }}` (the repo root; `.chezmoi.sourceDir` is `home/`) instead of hard-coding `$HOME/dotfiles` (confirmed 2026-12-04).
- **Fish layout** (done 2026-12-04, carried over). Shared config is `conf.d/main.fish` (tracked). `~/.config/fish/config.fish` is host-only and left to installers such as `pnpm setup`: not managed by chezmoi, so no `modify_` script is needed. `~/.config/fish/config.local.fish` holds this machine's variables and secrets; `create_private_config.local.fish` writes it from the example only when missing, with mode 600, replacing the setup step. (Without `private_`, `chezmoi diff` showed it changing the existing file from 600 to 644.)
- **Secrets stay out of the repo** (2026-12-04). The repo is public. `config.local.fish` and the SSH keys stay host-only files; chezmoi's password-manager templates are a Later idea.

### Tools

- **mise replaces asdf** (Aaron, 2026-12-04): "lets adopt mise". mise reads the existing `.tool-versions` and needs no plugin step, so the plugin-line drift (rust, fixed 2026-12-04) can't recur. Chosen partly for activity: on 2026-12-04 mise had 100+ releases since June to asdf's 2, and 4 open issues to asdf's 155.
- **mise's own config, exact versions** (Aaron, 2026-12-04: "lets migrate to whatever mise recommends for users who dont use asdf"; "i like to know exactly what versions i'm on"). Global versions live in `~/.config/mise/config.toml` (`home/dot_config/mise/config.toml`), mise's recommended global file, not `~/.tool-versions`. Versions stay exact, as today (`node = "26.13.0"`), with `[settings] pin = true` so `mise use -g node@lts` writes the exact version it resolved to. `mise outdated --bump` lists newer releases; `mise upgrade --bump` installs them and rewrites the pins. Aliases such as `lts` are for trying a version in one shell (`mise shell node@lts`), not for the config. `home/dot_tool-versions` stays until the mise step, so asdf keeps working between the cutover and the switch.
- **pnpm from its own installer, not mise** (Aaron, 2026-12-04): `curl -fsSL https://get.pnpm.io | sh -`, as pnpm's website documents. Weighed against mise (which installs pnpm's release binary and needs no shell config edits) and kept: "pnpm has changed a lot recently so it might be better to use it directly instead of a plugin in another tool", and "pnpm is also a dep i update very often compared to everything else": `pnpm self-update` is one command, where mise would mean editing `.tool-versions` each time. The installer writes its `PATH` block to `~/.config/fish/config.fish`, which is why that file stays host-only and unmanaged. The bootstrap runs it when `~/Library/pnpm/bin/pnpm` is missing, then calls pnpm by that full path. To confirm in the spike: `pnpm setup` seems to pick the shell config from `$SHELL`, which is still zsh when the bootstrap runs, so its `PATH` block may land in zsh's config; the tool's pnpm step then checks fish's `config.fish` has it (running `pnpm setup` with `SHELL` set to fish's path if not).
- **The Brewfile stays tracked, at `brew/Brewfile`** (Aaron, 2026-12-04: "brewfile is very important to keep … i dont care if it is symlinked its only useful for installing"). It sits outside `home/`, and the tool runs `brew bundle --file ~/dotfiles/brew/Brewfile`. The `~/Brewfile` link stow made goes: shell history (atuin, checked 2026-12-04) has no `brew bundle` run from `~`, only `cat brew/Brewfile` from the repo.
- **Rust stays** (Aaron, 2026-12-04). `.tool-versions` keeps it, so a fresh run installs a toolchain even though nothing on this machine uses it yet.
- **dnsmasq is set up by default** (Aaron, 2026-12-04). The Brewfile installs it; the default run also configures it: the `.test` line in `dnsmasq.conf`, the service started with `sudo brew services`, and `/etc/resolver/test`. Today's `install.sh` leaves this out of `all`.
- **`install.sh` stays as it is until the rewrite** (Aaron, 2026-12-04: "lets just leave the final test until we rewrite the installer"). After the cutover its `stow` and `asdf` steps are out of date, but nothing runs it: this Mac is cut over by hand (runbook), and the first full install from scratch waits for `bootstrap.sh` and the setup tool.
- **Specs live in `specs/`** (2026-12-04), outside `home/`, so chezmoi never applies them.

## Lessons carried over from `gwc`

From `specs/git-create-worktree/PRD.md`:

- **Hidden output.** Show each step's latest output line and elapsed time, say what network steps are waiting on, keep a full log file and print its path on failure.
- **Silent reuse of existing state.** Unexpected state stops the run and is reported: a real file where a link belongs is the fish incident above. The tool never answers chezmoi's "has changed since chezmoi last wrote it" prompt for you, and never runs `apply --force`.
- **Preconditions first.** Check everything before changing anything, and report every unmet precondition together. This is `check`.
- **An account after a failure.** Say which steps finished, which failed (with output and log path) and which didn't run. Most steps can be run again, so the way out is usually "fix this, run again".
- **A reporter interface.** Steps report events; tests use a recording reporter, the terminal one is checked by hand. Tests run real tools (chezmoi, fish) against a fake home folder in a temporary directory, with chezmoi's config, state and cache outside it (`--source`, `--destination`, `--config`, `--persistent-state`, `--cache`).
- **Same layout as `gwc`.** Source in `packages/setup/`, a small wrapper in `home/bin/`, no build step.

New to this tool:

- **Password prompts.** The Homebrew installer, `sudo` (for `/etc/shells`, dnsmasq) and `chsh` ask for a password. Clack's spinner puts the terminal in raw mode (see the Ctrl-C item in the `gwc` PRD), so a step that may prompt runs without a spinner, with the terminal handed straight to the command.

## Plan

Written 2026-12-04, revised the same day for chezmoi and mise, and again for the order: **nothing changes on this Mac until the whole modernisation is built** (Aaron, 2026-12-04: "I will not even test this untill we've fully modernised"). Everything below happens on the `modernise` branch in `~/dotfiles-modernise`; `~/dotfiles` stays on `main`, with stow and asdf, until the last step. The tool follows the method for lifting a shell script into Node from the `gwc` rewrite, building the read-only `check` first.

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
3. **Spike `setup check` only.** One file, inline, no abstractions. Each step answers "is this done?" and the run prints a report. It runs only against fake home folders in temporary directories, not this Mac, until the cutover (Aaron, 2026-12-04), even though it changes nothing. First slice: the home-folder steps (chezmoi config, dotfiles in sync, SSH key, fish in `/etc/shells`, login shell); the machine-wide steps follow once the report format feels right.
4. **Add the action steps, one slice at a time, test-first.** List each slice's tests in plain words, agree them, see them fail, then write the code. Tests run against fake home folders; Homebrew and Xcode steps are checked by hand at the cutover. Then reverse TDD for the spike's code: keep a copy, disable it, write the tests, see them fail, restore it.
5. **Write `bootstrap.sh`** (about 20 lines: Command Line Tools, Homebrew, `brew shellenv`, `brew install node`, pnpm's installer, `pnpm install`, hand over) and replace `install.sh` with it; rewrite the README's install section. `install.sh` is broken on the branch until then, which is fine because nothing runs it.
6. **Cut over, once.** Merge to `main` and run the runbook (Cutover, below) on this Mac, or the finished tool if it covers those steps by then; compare clean-shell snapshots from before and after. The fresh-Mac trial follows when there's a Mac to run it on (Open questions).

## Steps and their checks

Proposed. Every step needs a check ("is this done?") as well as the action. `brew bundle check` replaces today's `brew update` plus a full `brew bundle` on every run.

| Step                                    | Done when                                                                                                                                                                                      | Asks for a password | Action     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------- |
| Xcode Command Line Tools (bootstrap)    | `xcode-select -p` succeeds                                                                                                                                                                     | yes                 | guarded    |
| Homebrew (bootstrap)                    | `/opt/homebrew/bin/brew` exists                                                                                                                                                                | yes                 | guarded    |
| Node (bootstrap)                        | `/opt/homebrew/bin/node` exists                                                                                                                                                                | no                  | guarded    |
| Brewfile (installs chezmoi, mise, fish) | `brew bundle check` succeeds                                                                                                                                                                   | sometimes           | guarded    |
| chezmoi config                          | `~/.config/chezmoi/chezmoi.toml` sets `sourceDir` and `mode = "symlink"`                                                                                                                       | no                  | guarded    |
| Dotfiles                                | `chezmoi status` prints nothing                                                                                                                                                                | no                  | always run |
| Fish in `/etc/shells`                   | the line is present                                                                                                                                                                            | yes                 | guarded    |
| Fisher plugins                          | `fisher list` matches `fish_plugins`                                                                                                                                                           | no                  | always run |
| mise tools                              | mise lists no missing tools (command from mise's docs; confirmed by the smoke script)                                                                                                          | no                  | guarded    |
| pnpm (bootstrap)                        | `~/Library/pnpm/bin/pnpm` exists; fish's `config.fish` has its `PATH` block                                                                                                                    | no                  | guarded    |
| Workspace dependencies (bootstrap)      | `pnpm --config.verify-deps-before-run=error run verify-deps` exits 0 (`verify-deps` is a root script; pnpm checks `node_modules` against the lockfile before running it, and installs nothing) | no                  | always run |
| dnsmasq                                 | `/etc/resolver/test` exists, `dnsmasq.conf` has `address=/.test/127.0.0.1`, `demo.test` resolves                                                                                               | yes                 | guarded    |
| SSH key                                 | `~/.ssh/id_ed25519` exists, in a real folder                                                                                                                                                   | passphrase          | guarded    |
| Login shell (last)                      | `dscl . -read ~ UserShell` shows fish                                                                                                                                                          | yes                 | guarded    |

**Action:** _guarded_ steps run their action only when the check says it's needed, because the action asks for a password, is slow, or isn't safe to repeat (appending to `/etc/shells`). _Always run_ steps are cheap and safe to repeat, so the action runs every time and its exit code decides; their check is only for `setup check`'s report (Aaron, 2026-12-04, after asking whether checks are needed at all).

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

0. **Install the tools.** The Brewfile on the branch lists both.

   ```bash
   brew install chezmoi mise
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

5. **Point chezmoi at the repo.**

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

7. **Apply.**

   ```bash
   chezmoi apply -v
   chezmoi status
   ```

   Check: `chezmoi status` prints nothing.

8. **Snapshot after and compare.**

   ```bash
   env -i HOME=$HOME USER=$USER TERM=$TERM PATH=/usr/bin:/bin:/usr/sbin:/sbin /opt/homebrew/bin/fish -i -c 'printf "%s\n" $PATH; set --names --export; abbr --show; functions --names' > ~/cutover/after.txt
   diff ~/cutover/before.txt ~/cutover/after.txt
   ```

   Expected: only the `oc` abbreviation gone (opencode was removed).

9. **Use it.** Open a new terminal; `gwc -h`, `git trunk`, `nvim`, `ssh -T git@github.com` all work. Then delete `~/cutover` and the leftover `~/dotfiles/ssh/` (its `agent/` sockets), and `~/.config/opencode/` if it's no longer wanted.

#### The way back

- **Before step 7:** `git -C ~/dotfiles reset --hard <main before the merge>` (if step 4 ran), move the four SSH files back into `~/dotfiles/ssh/.ssh/` and `rmdir ~/.ssh`, then `cd ~/dotfiles && stow */`.
- **After step 7:** first remove chezmoi's files, keeping `config.local.fish` (it's managed through `create_`, but holds this machine's secrets), then the same as above. Names with spaces (the fish themes) need the newline-to-NUL step:

  ```bash
  chezmoi managed --include=files,symlinks --path-style=absolute | grep -v '/config.local.fish$' | tr '\n' '\0' | xargs -0 rm
  ```

### mise

- [x] Brewfile: `mise` in, `asdf` out; `main.fish`: `mise activate fish` (by Homebrew's full path, after the `PATH` lines) in place of the asdf lines; `home/dot_tool-versions` deleted (2026-12-04).
- [x] `home/dot_config/mise/config.toml` with the exact versions from `.tool-versions` and `pin = true` (2026-12-04).
- [ ] At the cutover: `mise install` installs every tool in the config, and the clean-shell snapshot shows the same versions on `PATH` as asdf's. `~/.asdf` and `brew uninstall asdf` after that.

### The tool

- [ ] `setup check` reports every step in the table: done, missing or drifted. It changes nothing.
- [ ] Spike, first slice (2026-12-04): `packages/setup/src/check.ts`, the five home-folder steps, tried on three fake homes (empty, set up, drifted). Reviewed (Aaron, 2026-12-04: "looks fine i'll give more feedback when i actually test"): the report wording is revisited after the cutover run. Reverse TDD done (2026-12-04): `--json` added for tests; 9 tests in `check.test.ts` (fake homes with `mkdtempDisposableSync`, real chezmoi applied into them) failed with the checks disabled and pass with the spike restored unchanged. They check states and key facts, not wording. They need `chezmoi` on the PATH: installed with Homebrew on 2026-12-04 (binary only, no `~/.config/chezmoi`, so nothing in `~` changed). `turbo.json` adds `home/**` to `setup#test` inputs, so an edit in `home/` reruns them instead of replaying the cache.
- [ ] Every step has a check and an action; running again only does what's missing.
- [x] Refactor the spike into `checks.ts`, the `Machine` port and real adapter (`machine.ts`) and the CLI (`check.ts`); the 9 CLI tests pass unchanged (2026-12-04).
- [x] Machine-wide checks, test-first with the fake adapter (2026-12-04): Command Line Tools, Homebrew, Node, Brewfile, mise tools (`mise ls --global --missing`), Fisher plugins, pnpm, workspace dependencies (`verify-deps-before-run`), dnsmasq (resolver file, `.test` line, `demo.test` resolves). 15 tests in `checks.machine.test.ts` failed against a stub, then pass. `--only home|machine` keeps the CLI tests (real adapter) off the machine-wide checks.
- [ ] `--debug`: a logging adapter that prints each call and its raw result.
- [ ] `pnpm smoke`: the real adapter, read-only, checking each tool's output shape. First run at the cutover.
- [ ] Each step shows its label, live elapsed time and latest output line; a log file keeps everything and its path is printed on failure.
- [ ] After a failure: which steps finished, which failed, which didn't run.
- [ ] Steps that may ask for a password run without a spinner, with the terminal handed to the command.
- [ ] Fisher and `brew bundle` rerun only when the hash of `fish_plugins` or the Brewfile changed.
- [x] Root `package.json` (`packageManager: pnpm@12.18.0`, `test` and `typecheck` run across packages) and `pnpm-workspace.yaml` for `packages/*`; `packages/git-create-worktree/` joined with its lockfile moved to the root, every locked version unchanged; `pnpm typecheck` passes and `pnpm test` runs 91 tests green from the root (2026-12-04).
- [x] Turborepo for root tasks: `turbo.json` with `test` and `typecheck`; first run green, second run a full cache hit (5 ms) (2026-12-04).
- [x] pnpm catalog for every dependency, `catalogMode: prefer`; locked versions unchanged, typecheck and 91 tests green without cache (2026-12-04).
- [ ] `packages/typescript-config` (base `tsconfig`), and a shared Vitest config if needed, once `packages/setup` exists.
- [ ] `bootstrap.sh`: Command Line Tools, Homebrew, `brew shellenv`, `brew install node`, pnpm's installer, `pnpm install`, hand over.

## Next

- [ ] Spike the step runner with Effect when the action steps start, and compare with `gwc`'s (`specs/setup/effect-report.md`; Aaron, 2026-12-04: "use Effect lib for the stateful code if it helps").
- [ ] The fresh-Mac trial (Open questions).
- [ ] `install.sh` becomes the bootstrap or a wrapper; README install section rewritten.

## Later

- A shared `packages/cli-kit/` (reporter, step runner, output formatting) that `gwc` and this tool both depend on with `"workspace:*"` (Aaron, 2026-12-04: "interesting for much later"). Until then each tool keeps its own code (Decisions); revisit once both tools are stable and the duplicated parts are clear.
- Secrets from a password manager through chezmoi templates, replacing secrets in `config.local.fish`.
- Per-machine templates, if a second Mac (personal and work) needs different config.

## Open questions

- **How to try it on a fresh Mac?** Only the bootstrap needs one; while building, fake-home tests cover the rest. A macOS virtual machine (Tart or UTM) is the real test: the hardware supports it, but this Mac is company-managed (MDM), so whether a VM is allowed is a question for IT. Options: ask IT, use a personal Mac, or treat the next new Mac as the trial (bugs then mean "fix, run again"). A new user account was ruled out (2026-12-04): Aaron doesn't think the managed Mac lets him create extra admin accounts, and in any case every round needs `sudo` and a fresh clone, and it shares `/opt/homebrew`, so it doesn't test installing Homebrew.
