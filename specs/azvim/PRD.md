# AzVim: PRD

AzVim is the Neovim config in `home/dot_config/nvim` (linked into `~/.config/nvim`). This spec collects its decisions and follow-ups, which until now had no home (Aaron, 2026-12-08: the Fugitive prompt belongs in a spec for AzVim).

## Decisions

- **Copilot removed** (2026-12-08): its entry is gone from the LSP list in `lua/azvim/plugins/configs/lsp.lua`. Its server, `copilot-language-server`, is still installed through Mason; `:MasonUninstall copilot-language-server` removes it.

## Now

## Next

## Later

- **"Press ENTER" after committing with Fugitive** (Aaron, 2026-12-08: park it for later). After `cc` and `:wq` in Fugitive's status window, Neovim shows a blank screen with "Press ENTER or type command to continue". Known Fugitive behaviour (tpope/vim-fugitive#1510, "working as intended"): git's commit output is longer than the command line. Fix from that issue: remap `cc`, `ca`, `ce` to `:Git commit --quiet …` in `home/dot_config/nvim/after/ftplugin/fugitive.lua`; or a taller `cmdheight`. Not explained: Aaron doesn't remember seeing it before, and in a scratch test noice showed the output as a popup with no prompt. Ruled out: copilot (removed, prompt still there) and git hooks (none). Candidate: Neovim 0.12.5 → 0.12.7 on 2026-12-08 via the Neovim step; `bob use v0.12.5` would show it.
