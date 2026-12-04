# dotfiles

TypeScript development with neovim.

## Installation

Run specific parts of the setup:

```bash
./install.sh          # show available commands
./install.sh all      # full installation
./install.sh brew     # install Homebrew and apps
./install.sh fish     # configure Fish shell + Fisher plugins
./install.sh stow     # link dotfiles with stow
./install.sh asdf     # install asdf plugins and languages
```

### Notes

- **Fish plugins**: Tracked in `fish/.config/fish/fish_plugins` - add plugins with `fisher install <plugin>` and they'll be saved automatically
- **Stow conflicts**: If stow fails because a target file already exists, first find out why (see "Recipe: when a tool replaces a symlink" below). `stow --adopt */` moves the existing file *over the tracked one* and links it, so only use it when you want the machine's copy, then review with `git diff` and `git restore` what you don't want

### Partial Directory Tracking

Some tools have directories containing both config we want to track and auto-generated files we don't (plugin files, caches, state). By default, stow symlinks entire directories, which would cause those generated files to end up in the repo.

**Solution**: Use `--no-folding` in `.stowrc`. This makes stow create real directories and only symlink individual files. Generated files stay local and never end up in dotfiles.

**Example - Fish**: The `functions/` directory contains both custom functions (`mcd.fish`, `gwc.fish`) and Fisher plugin files. With `--no-folding`, stow symlinks only our custom functions while Fisher's plugins remain as regular files.

**Example - Claude**: The `~/.claude/` directory contains custom commands/skills alongside generated files (history, cache). With `--no-folding`, stow symlinks only the files in dotfiles while Claude's runtime files stay local.

### Recipe: keeping things out of stow

`install.sh` runs `stow */`, so every top-level folder is a package and everything in it is linked into `~`. Pick the case that fits:

**A folder that isn't config** (docs, specs): put a `.stow-local-ignore` inside it that ignores everything. Stow still takes the folder as a package, but links nothing from it.

```bash
# specs/.stow-local-ignore
.*
```

**Part of a package shouldn't be linked** (source code next to a script): list it in that package's `.stow-local-ignore`, with `^/` to match from the package root. This file *replaces* stow's built-in ignore list, so copy the defaults in first (see `bin/.stow-local-ignore`).

```bash
# bin/.stow-local-ignore: links bin/bin/git-create-worktree, not its source
^/git-create-worktree
```

**A file that differs per machine** (secrets, installer edits): don't track it at all; `--no-folding` lets it sit in a stowed folder as a regular file. Fish uses this:

- `~/.config/fish/conf.d/main.fish`: tracked, the shared config.
- `~/.config/fish/config.fish`: host-only, for installers such as `pnpm setup`, which rewrite it and would replace a symlink with a real file.
- `~/.config/fish/config.local.fish`: host-only, this machine's variables and secrets (created from `config.local.example.fish`).

**Doesn't work:** `--ignore=specs` in `.stowrc`. It matches files *inside* packages, not package names, so the folder is still stowed.

**Check before and after a change** with a dry run. It lists what would be linked and reports any conflict, such as a real file where a link belongs:

```bash
stow -n -v */
```

### Recipe: when a tool replaces a symlink

Some installers rewrite a config file instead of editing it in place, which turns the symlink into a regular file. The repo copy stops being used, and the next `stow */` stops with a conflict:

```text
cannot stow dotfiles/fish/.config/fish/config.fish over existing target .config/fish/config.fish since neither a link nor a directory
```

Seen on 2026-11-06: the pnpm installer (`curl -fsSL https://get.pnpm.io | sh -`) rewrote `~/.config/fish/config.fish` to add its `PATH` block.

1. **Compare the two copies.** The difference is usually just what the tool added.

   ```bash
   diff ~/.config/fish/config.fish ~/dotfiles/fish/.config/fish/config.fish
   ```

2. **Find what wrote it.** Look at the file's modification time, then at shell history around it.

   ```bash
   ls -l ~/.config/fish/config.fish
   atuin search --after "2026-11-06 20:00" --before "2026-11-06 20:30" --format "{time} {command}" ""
   ```

3. **Decide who owns the file.**
   - *The tool will write to it again* (installers, `pnpm setup`): give the file to the tool. Move your config somewhere the tool doesn't write, such as `conf.d/main.fish` for fish, and leave the original untracked. See "A file that differs per machine" above.
   - *It was a one-off:* copy anything worth keeping into the repo version, then link it again:

     ```bash
     rm ~/.config/fish/config.fish && cd ~/dotfiles && stow fish
     ```

4. **Check nothing changed for the shell.** Take a snapshot of a clean shell before the fix and again after, then compare. `env -i` stops the current session's `PATH` from hiding what the config sets, and `--names` keeps secrets out of the file.

   ```bash
   env -i HOME=$HOME USER=$USER TERM=$TERM PATH=/usr/bin:/bin:/usr/sbin:/sbin /opt/homebrew/bin/fish -i -c 'printf "%s\n" $PATH; set --names --export; abbr --show; functions --names' > /tmp/before.txt
   # ...make the fix, run the same command into /tmp/after.txt, then:
   diff /tmp/before.txt /tmp/after.txt
   ```

5. **Run the stow dry run again** (`stow -n -v */`): no conflicts.

## AzVim

My Neovim distribution is called [AzVim](https://github.com/aaronmcadam/dotfiles/tree/main/nvim/.config/nvim).

## Inspiration

The following repos were useful when building these files:

- https://github.com/thoughtbot/dotfiles
- https://github.com/thoughtbot/laptop
- https://github.com/LunarVim/nvim-basic-ide
- https://github.com/Mach-OS/Machfiles
