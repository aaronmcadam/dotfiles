# AzVim: PRD

AzVim is the Neovim config in `home/dot_config/nvim` (linked into `~/.config/nvim`). This spec collects its decisions and follow-ups, which until now had no home (Aaron, 2026-12-08: the Fugitive prompt belongs in a spec for AzVim).

## Decisions

- **Copilot removed** (2026-12-08): its entry is gone from the LSP list in `lua/azvim/plugins/configs/lsp.lua`. Its server, `copilot-language-server`, is still installed through Mason; `:MasonUninstall copilot-language-server` removes it.

## Now

## Next

## Later

- **"Press ENTER" after committing with Fugitive** (Aaron, 2026-12-08: park it for later). After `cc` and `:wq` in Fugitive's status window, Neovim shows a blank screen with "Press ENTER or type command to continue". Known Fugitive behaviour (tpope/vim-fugitive#1510, "working as intended"): git's commit output is longer than the command line. Fix from that issue: remap `cc`, `ca`, `ce` to `:Git commit --quiet …` in `home/dot_config/nvim/after/ftplugin/fugitive.lua`; or a taller `cmdheight`. Not explained: Aaron doesn't remember seeing it before, and in a scratch test noice showed the output as a popup with no prompt. Ruled out: copilot (removed, prompt still there) and git hooks (none). Candidate: Neovim 0.12.5 → 0.12.7 on 2026-12-08 via the Neovim step; `bob use v0.12.5` would show it.
- **TypeScript 7 support: typescript-tools can't start in TypeScript 7 projects** (Aaron, 2026-12-08: we need an answer for TypeScript 7; he hasn't looked into tsgo support in Neovim yet). Opening a `.ts` file in this repo gives "Cannot find tsserver executable in local project nor global npm installation" from typescript-tools.nvim (`lua/azvim/plugins/coding.lua`). Two causes, both seen on 2026-12-08:
  - this repo uses `typescript@7.0.2`, the native rewrite, which ships no `lib/tsserver.js` (its `lib/` has `tsc.js`, `getExePath.js` and `version.cjs`); typescript-tools needs `tsserver.js`;
  - there's no global fallback: mise's Node 26.13.0 has only `npm` in its global `node_modules`. Probably asdf's Node had a global `typescript` before the cutover (not checked).
  - Projects with TypeScript 6 installed locally work: typescript-tools finds their local `tsserver.js` (Aaron checked, 2026-12-08). TypeScript 5 not tried, but it ships `tsserver.js` too.
  - Options discussed: a global TypeScript 6 through mise as a fallback (quick, but the editor would check TypeScript 7 code with 6, unlike `pnpm check-types`); or TypeScript 7's own language server through Neovim's built-in LSP for TypeScript 7 projects, keeping typescript-tools for older ones.
  - To find out first: TypeScript 7.0's language-server command, nvim-lspconfig's config for it, how to pick the server per project, and which typescript-tools features would be lost.
- **Rebuild two Mason tools after asdf's removal** (2026-12-08): `codespell` and `cmake-language-server` have Python virtualenvs built on asdf's Python 3.13.2, removed at the cutover, so their `python` links point nowhere. `:MasonInstall --force codespell cmake-language-server` rebuilds them on the current Python.
