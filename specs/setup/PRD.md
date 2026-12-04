# Setup tool

Replace `install.sh` with a short bash bootstrap that hands over to a tested TypeScript setup tool, built the way `git-create-worktree` (the tool behind `gwc`) was rebuilt. Written 2026-12-04, from an audit of these dotfiles the same day.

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

- **TypeScript, like `gwc`** (2026-12-04). Complex CLIs are easier to write and test in TypeScript, and the `gwc` rewrite worked out the method.
- **A bash bootstrap, kept as small as possible** (2026-12-04). It's the only part that runs before Node exists: Xcode Command Line Tools, Homebrew, `eval "$(/opt/homebrew/bin/brew shellenv)"` for its own run, `brew install node`, `npm ci` for the tool's packages, then hand over to the tool.
- **The tool runs on Homebrew's Node, not mise's** (2026-12-04). mise's Node only exists after `mise install`, which the tool itself runs.
- **The login shell changes last** (2026-12-04). The tool runs as its own process with its own `PATH`, so nothing during the run depends on the login shell, and zsh never needs Homebrew set up. `chsh` only affects new terminals; the run ends with "open a new terminal".
- **Packages, like `gwc`** (Aaron, 2026-12-04): "i want the same top class experience". Commander, Clack, picocolors and tinyexec, not only Node's built-ins. pnpm doesn't exist when the bootstrap runs, so this tool uses npm and `package-lock.json`, and the bootstrap runs `npm ci` in the tool's folder before handing over.
- **Stow every folder (`*/`)** (Aaron, 2026-12-04), not a named list. Every folder is opted in, and a folder opts itself out with a `.stow-local-ignore` (as `specs/` does). A named list would be fine too, but the ignore file keeps the decision inside the folder it's about. `check` lists what `stow -n -v */` would link and flags stray files such as `.DS_Store`. Revisit if a top-level folder gets linked by mistake.
- **Rust stays** (Aaron, 2026-12-04). `.tool-versions` keeps it, so a fresh run installs a toolchain even though nothing on this machine uses it yet.
- **mise replaces asdf** (Aaron, 2026-12-04): "lets adopt mise". The rewrite writes the version-manager step for mise, not asdf. mise reads the existing `.tool-versions` and needs no plugin step, so the plugin-line drift (rust, fixed 2026-12-04) can't recur. Chosen partly for activity: on 2026-12-04 mise had 100+ releases since June to asdf's 2, and 4 open issues to asdf's 155.
- **chezmoi replaces stow, in symlink mode** (Aaron, 2026-12-04): "i just want something modern that'd work properly for me … its not hard to revert". Built on a `chezmoi` branch. First kept stow for its clearer mental model; changed after comparing. A throwaway trial on the fish files (chezmoi 2.74.2, 2026-12-04) showed:
  - `mode = "symlink"` links plain files back into the source, so Fisher's and Lazy's edits land in the repo, as with stow. `create_`, `modify_` and template files stay real files.
  - `create_config.local.fish` is written once; later edits survive `apply`.
  - `modify_config.fish` with `# >>> dotfiles` markers keeps pnpm's block and adds its own once, however often `apply` runs.
  - `run_onchange_after_fisher.sh.tmpl`, holding a hash of `fish_plugins`, ran once over two applies and again after `fish_plugins` changed.
  - In copy mode, `chezmoi diff` after a Fisher edit shows `apply` *removing* the new line: the reason to use symlink mode.
  - chezmoi refuses to manage files under its own config folder ("is protected").
  Others weighed and set aside: home-manager (Nix, also replaces the Brewfile and mise), yadm, dotbot, rcm, Dotter, dotdrop, Tuckr.
- **Fish layout** (done 2026-12-04). Shared config is `fish/.config/fish/conf.d/main.fish` (tracked, stowed). `~/.config/fish/config.fish` is host-only and left to installers such as `pnpm setup`. `~/.config/fish/config.local.fish` is host-only for this machine's variables and secrets, created from `config.local.example.fish` only when missing. pnpm's `PATH` block isn't tracked: the pnpm installer writes it.
- **dnsmasq is set up by default** (Aaron, 2026-12-04). The Brewfile installs it; the default run also configures it: the `.test` line in `dnsmasq.conf`, the service started with `sudo brew services`, and `/etc/resolver/test`. Today's `install.sh` leaves this out of `all`.
- **Specs live in `specs/`** (2026-12-04). `stow */` still treats the folder as a package, so `specs/.stow-local-ignore` ignores everything in it and nothing is linked into `~`. Stow's `--ignore` (as in `.stowrc`) can't do this: it matches files inside packages, not package names.

## Lessons carried over from `gwc`

From `specs/git-create-worktree/PRD.md`:

- **Hidden output.** Show each step's latest output line and elapsed time, say what network steps are waiting on, keep a full log file and print its path on failure.
- **Silent reuse of existing state.** Unexpected state stops the run and is reported: a real file where a link belongs is the fish incident above. No `stow --adopt`.
- **Preconditions first.** Check everything before changing anything, and report every unmet precondition together. This is `check`.
- **An account after a failure.** Say which steps finished, which failed (with output and log path) and which didn't run. Most steps can be run again, so the way out is usually "fix this, run again".
- **A reporter interface.** Steps report events; tests use a recording reporter, the terminal one is checked by hand. Tests run real tools (for example `stow`) against a fake home folder in a temporary directory.
- **Same layout as `gwc`.** Source in `bin/<tool>/`, excluded by `bin/.stow-local-ignore`, a small wrapper in `bin/bin/`, no build step.

New to this tool:

- **Password prompts.** The Homebrew installer, `sudo` (for `/etc/shells`, dnsmasq) and `chsh` ask for a password. Clack's spinner puts the terminal in raw mode (see the Ctrl-C item in the `gwc` PRD), so a step that may prompt runs without a spinner, with the terminal handed straight to the command.

## Plan

Written 2026-12-04. It follows the method for lifting a shell script into Node that came out of the `gwc` rewrite, and builds the read-only `check` first: it's useful on this machine straight away and can't break anything.

```mermaid
flowchart LR
  Q[settle questions] --> R[checklists in PRD]
  R --> S[spike: check only]
  S --> D[do steps, test-first]
  D --> B[bootstrap.sh]
  B --> F[fresh-Mac trial]
  F --> W[switch over]
```

1. **Settle the open questions** below. They change what gets built.
2. **Add Now, Next and Later checklists to this PRD**, like `gwc`'s. One document per tool: the PRD holds the why, the decisions and the checklists. Now covers `check`, a check and an action for every step, safe reruns, visible output, the account after a failure, and no spinner on steps that ask for a password.
3. **Spike `setup check` only.** One file, inline, no abstractions. Each step answers "is this done?" against this machine, and the run prints a report. It's safe to run any time, and it would have caught the fish link drift.
4. **Add the action steps, one slice at a time, test-first.** List each slice's tests in plain words, agree them, see them fail, then write the code. Tests run real `stow` and fish against a fake home folder in a temporary directory; Homebrew and Xcode steps are checked by hand. Then reverse TDD for the spike's code: keep a copy, disable it, write the tests, see them fail, restore it.
5. **Write `bootstrap.sh`.** About 20 lines: Command Line Tools, Homebrew, `brew shellenv` for its own run, `brew install node`, `npm ci` in the tool's folder, then hand over to the tool.
6. **Try it on a fresh Mac.** The only real test of the bootstrap. How is an open question.
7. **Switch over.** `install.sh` becomes the bootstrap or a wrapper, the README's install section is rewritten, and the old script stays in git history.

## Steps and their checks

Proposed. Every step needs a check ("is this done?") as well as the action. `brew bundle check` replaces today's `brew update` plus a full `brew bundle` on every run.

| Step | Done when | Asks for a password |
|---|---|---|
| Xcode Command Line Tools (bootstrap) | `xcode-select -p` succeeds | yes |
| Homebrew (bootstrap) | `/opt/homebrew/bin/brew` exists | yes |
| Node (bootstrap) | `/opt/homebrew/bin/node` exists | no |
| Brewfile | `brew bundle check` succeeds | sometimes |
| Stow | `stow -n -v */` has nothing to link and no conflicts | no |
| Fish in `/etc/shells` | the line is present | yes |
| Fisher plugins | `fisher list` matches `fish_plugins` | no |
| `config.local.fish` | the file exists | no |
| mise tools | `mise ls --missing` lists nothing for `.tool-versions` (command to confirm in the spike) | no |
| pnpm | `~/Library/pnpm/bin/pnpm` exists | no |
| `git-create-worktree` dependencies | `node_modules` matches the lockfile | no |
| dnsmasq | `/etc/resolver/test` exists and `demo.test` resolves | yes |
| SSH key | `~/.ssh/id_ed25519` exists | passphrase |
| Login shell (last) | `dscl . -read ~ UserShell` shows fish | yes |

## Open questions

- **How to try it on a fresh Mac?** Only the bootstrap needs one; while building, fake-home tests cover the rest (plan step 4). A macOS virtual machine (Tart or UTM) is the real test: the hardware supports it, but this Mac is company-managed (MDM), so whether a VM is allowed is a question for IT. Options: ask IT, use a personal Mac, or treat the next new Mac as the trial (bugs then mean "fix, run again"). A new user account was ruled out (2026-12-04): Aaron doesn't think the managed Mac lets him create extra admin accounts, and in any case every round needs `sudo` and a fresh clone, and it shares `/opt/homebrew`, so it doesn't test installing Homebrew.
- **Sharing code with `gwc`** (reporter, step runner): only after the spike settles this tool's design.
