# CLAUDE.md (dotfiles repo)

Instructions for working in this repo. `home/CLAUDE.md` is different: it's the global file applied to `~/CLAUDE.md`.

## Layout

- `home/` is chezmoi's source (`.chezmoiroot`): it mirrors `~`, with chezmoi's name prefixes (`dot_`, `private_`, `executable_`, `create_`). Nothing outside `home/` is applied.
- chezmoi runs in symlink mode: plain files in `~` are links into `home/`. Private, executable, template and `create_` files are real copies.
- The repo root is a pnpm workspace (`package.json`, `pnpm-workspace.yaml`, one `pnpm-lock.yaml`); run pnpm from the root; `pnpm test` and `pnpm check-types` go through Turborepo (`turbo.json`), and `pnpm test --force` skips its cache. `pnpm lint` (oxlint) and `pnpm format` / `pnpm format:check` (oxfmt, `.oxfmtrc.json`) run from the root over the whole repo, except `home/` and the exports. Versions live once in the `catalog:` of `pnpm-workspace.yaml` and packages write `"catalog:"`. Its packages, the TypeScript tools, are in `packages/<name>/` (they extend `@repo/typescript-config/base.json`; shared packages are `@repo/…`, which marks them as internal and never published; tools stay unscoped), and their wrappers live in `home/bin/`.
- `specs/<tool>/PRD.md` holds one spec per tool: why, decisions, plan, Now/Next/Later checklists. No separate requirements file.
- `brew/Brewfile` is the Homebrew list; the setup tool runs `brew bundle --file` on it.

## Rules

- Edit tracked config in `home/`, not in `~`. For a real-file copy edited in `~`, run `chezmoi re-add <file>`.
- Check with `chezmoi diff` and `chezmoi status` (both read-only) before and after a change. Never `chezmoi apply --force`, and never answer chezmoi's "has changed since chezmoi last wrote it" prompt without finding out why (README recipe).
- The repo is public: no work names, hosts or secrets in any file, including specs.
- `~/.config/fish/config.local.fish` holds secrets: never print it. `~/.config/fish/config.fish` is host-only and left to installers.
- Verify shell config changes with a clean-fish snapshot before and after (README, "when a tool rewrites a managed file", step 4).
- Third-party Claude skills and commands are installed on the host, not tracked here.
