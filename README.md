# dotfiles

TypeScript development with neovim.

## Installation

On a fresh Mac, one command. It installs the Command Line Tools (then asks you to run it again), clones this repo into `~/dotfiles`, installs Homebrew and pnpm (pnpm brings the Node the repo's scripts run on), then hands over to `setup`:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/aaronmcadam/dotfiles/main/bootstrap.sh)"
```

`setup` asks for your password once, then the new SSH key's passphrase, and can be left to finish until its last step. At the very end it adds the key to GitHub, since `.gitconfig` sends every GitHub URL over SSH (`insteadOf`): on a fresh Mac that opens the browser to log in to GitHub with `gh`.

On a Mac that's already set up, run either from the repo. Both are safe to repeat:

```bash
~/dotfiles/bootstrap.sh            # everything again; only what's missing changes
~/dotfiles/bootstrap.sh --dry-run  # print what setup would do; change nothing
```

Afterwards, `azdot` (in `~/bin`, from `home/bin/executable_azdot.tmpl`) runs the same tool from any folder. `azdot check` reports which steps are done, without changing anything, and `azdot setup` runs it again (safe to repeat; `--dry-run` prints what it would do):

```bash
azdot check
azdot setup --dry-run
```

### Notes

- **Fish plugins**: tracked in `home/dot_config/fish/fish_plugins`. `fisher install <plugin>` writes through chezmoi's link, so the change lands in this repo.
- **Is this machine in sync?** `chezmoi status` prints nothing when `~` matches the repo; `chezmoi diff` shows exactly what `chezmoi apply` would change. Both are read-only.
- **chezmoi asks "has changed since chezmoi last wrote it"**: something else edited the file. Find out why first (see "Recipe: when a tool rewrites a managed file" below). Don't reach for `chezmoi apply --force`.

### How the repo maps to `~`

`.chezmoiroot` holds `home`, so `home/` mirrors your home folder and nothing else in the repo is applied. Names in `home/` carry chezmoi's prefixes, which it strips when it writes the file:

| In `home/`                                         | In `~`                                                    |
| -------------------------------------------------- | --------------------------------------------------------- |
| `dot_config/fish/conf.d/main.fish`                 | `.config/fish/conf.d/main.fish`                           |
| `private_dot_ssh/config`                           | `.ssh/config`, owner-only permissions                     |
| `bin/executable_git-trunk`                         | `bin/git-trunk`, executable                               |
| `dot_config/fish/create_private_config.local.fish` | `.config/fish/config.local.fish`, written only if missing |

`chezmoi add <file>` picks the name for you.

**Links or copies.** chezmoi runs in symlink mode (`mode = "symlink"` in `~/.config/chezmoi/chezmoi.toml`). Plain files become links into this repo, so editing either side is the same edit, and tools that rewrite their own config (Fisher, Lazy's `lazy-lock.json`) write straight into the repo. Files that are private, executable, templates or `create_` are written as real files: edit them in `home/` and run `chezmoi apply`, or edit them in `~` and run `chezmoi re-add`.

**Only the files you track.** chezmoi manages files one by one; folders in `~` are real folders. Generated files next to tracked ones (Fisher's plugin functions in `~/.config/fish/functions/`, Claude's history and cache in `~/.claude/`) stay local and never end up in the repo.

### Recipe: keeping things out of `~`

**Not config** (specs, tool source in `packages/`, exports you import by hand, the Brewfile): keep it outside `home/`. It's tracked but never applied.

**Inside `home/` but not on every machine**: list the target path in `home/.chezmoiignore`. It takes glob patterns and can be a template, to skip a file on one machine only.

```text
# home/.chezmoiignore
.config/some-tool/cache
```

**A file that differs per machine** (secrets, installer edits): don't track it, or track only a starting copy with `create_`. Fish uses both:

- `~/.config/fish/conf.d/main.fish`: tracked, the shared config.
- `~/.config/fish/config.fish`: not managed, left to installers such as pnpm's, which rewrite it.
- `~/.config/fish/config.local.fish`: this machine's variables and secrets, written once from `create_private_config.local.fish` and never touched again.

**Check before and after a change**: `chezmoi managed` lists every file chezmoi owns, and `chezmoi status` should be empty after `chezmoi apply`.

### Recipe: when a tool rewrites a managed file

Some installers rewrite a config file instead of editing it in place, which replaces chezmoi's link with a regular file. The repo copy stops being used. `chezmoi status` lists the file, and `chezmoi apply` stops to ask:

```text
.config/fish/config.fish has changed since chezmoi last wrote it (overwrite/all-overwrite/skip/Skip-conflicts/quit)?
```

Seen on 2026-11-06 (under stow): the pnpm installer (`curl -fsSL https://get.pnpm.io | sh -`) rewrote `~/.config/fish/config.fish` to add its `PATH` block. That's why `config.fish` is no longer managed.

1. **See what changed.** `chezmoi diff` shows what `apply` would do, so the tool's additions show up as lines `apply` would _remove_.

   ```bash
   chezmoi diff ~/.config/fish/config.fish
   ```

2. **Find what wrote it.** Look at the file's modification time, then at shell history around it.

   ```bash
   ls -l ~/.config/fish/config.fish
   atuin search --after "2026-11-06 20:00" --before "2026-11-06 20:30" --format "{time} {command}" ""
   ```

3. **Decide who owns the file.**
   - _The tool will write to it again_ (installers): give the file to the tool. Move your config somewhere the tool doesn't write, such as `conf.d/main.fish` for fish, then stop managing the file with `chezmoi forget ~/.config/fish/config.fish`. If you and the tool must share one file, a `modify_` script can keep your lines between marker comments and leave the tool's alone.
   - _Keep the machine's version:_ `chezmoi re-add <file>` copies it into the repo; review with `git diff`, then `chezmoi apply` to link it again.
   - _Keep the repo's version:_ `chezmoi apply <file>` and answer `overwrite`.

4. **Check nothing changed for the shell.** Take a snapshot of a clean shell before the fix and again after, then compare. `env -i` stops the current session's `PATH` from hiding what the config sets, and `--names` keeps secrets out of the file.

   ```bash
   env -i HOME=$HOME USER=$USER TERM=$TERM PATH=/usr/bin:/bin:/usr/sbin:/sbin /opt/homebrew/bin/fish -i -c 'printf "%s\n" $PATH; set --names --export; abbr --show; functions --names' > /tmp/before.txt
   # ...make the fix, run the same command into /tmp/after.txt, then:
   diff /tmp/before.txt /tmp/after.txt
   ```

5. **`chezmoi status` is empty again.**

### Recipe: trying and switching language versions (mise)

Global versions live in `~/.config/mise/config.toml`, pinned to exact versions (`node = "26.13.0"`) so it's always clear what's installed. `pin = true` there makes mise write exact versions even when you ask for an alias like `lts`.

**Try a version in one shell**, without changing the default. It installs the version if needed and lasts until the shell closes:

```fish
mise shell node@lts      # or node@24, node@latest
node -v
mise shell --unset node  # back to the default
```

For a single command: `mise exec node@lts -- node -v`.

**Make it the default.** This writes the exact version it resolved (for example `node = "26.14.0"`) into `config.toml`, which is a link into this repo, so the change shows up in `git diff`:

```fish
mise use -g node@lts
```

**Update everything:**

```fish
mise outdated --bump   # what's newer
mise upgrade --bump    # install it and rewrite the pins
```

### Recipe: reviewing a branch, then adding commits to it (azwt)

Keep one review worktree per project and check branches out there **detached**: you see exactly what was pushed, and no local branch is left behind. In the review worktree:

```fish
git fetch
git switch --detach origin/some-fix
```

Run the same two lines again when the author pushes more; `git pull` doesn't work on a detached checkout.

**To add your own commits** (a refactor, a small change before it merges), open the branch in a worktree of its own, from anywhere in the project:

```fish
azwt -r some-fix
```

It creates a local `some-fix` tracking `origin/some-fix` and changes into it, so `git push` and `git pull` work against the author's branch. Nothing is pushed until you push.

**If you checked the branch out without `--detach`** (`git switch some-fix` or `git checkout some-fix`), there's now a local branch, held by the review worktree, and `azwt -r` stops and says so. In the review worktree, detach and drop the local branch:

```fish
git switch --detach
git branch -d some-fix
```

`git switch --detach` stays on the same commit, so no files change. `git branch -d` refuses if the branch has commits that aren't on `origin`; if it does, push them first, or keep working on that branch where it is.

## AzVim

My Neovim distribution is called [AzVim](https://github.com/aaronmcadam/dotfiles/tree/main/home/dot_config/nvim).

## Inspiration

The following repos were useful when building these files:

- https://github.com/thoughtbot/dotfiles
- https://github.com/thoughtbot/laptop
- https://github.com/LunarVim/nvim-basic-ide
- https://github.com/Mach-OS/Machfiles
