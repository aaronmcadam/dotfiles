# CLAUDE.md (dotfiles repo)

Instructions for working in this repo. `home/CLAUDE.md` is different: it's the global file applied to `~/CLAUDE.md`.

## Layout

- `home/` is chezmoi's source (`.chezmoiroot`): it mirrors `~`, with chezmoi's name prefixes (`dot_`, `private_`, `executable_`, `create_`). Nothing outside `home/` is applied.
- chezmoi runs in symlink mode: plain files in `~` are links into `home/`. Private, executable, template and `create_` files are real copies.
- The repo root is a pnpm workspace (`package.json`, `pnpm-workspace.yaml`, one `pnpm-lock.yaml`); run pnpm from the root; `pnpm test` and `pnpm check-types` go through Turborepo (`turbo.json`); `pnpm test --force` skips its cache (needed after upgrading a tool the tests run, such as chezmoi; a test that reads files outside its package lists them in that package's `turbo.json` inputs: `specs/setup/turborepo-report.md`). `pnpm lint` (oxlint) and `pnpm format` / `pnpm format:check` (oxfmt, `.oxfmtrc.json`) run from the root over the whole repo, except `home/` and the exports. Versions live once in the `catalog:` of `pnpm-workspace.yaml` and packages write `"catalog:"`. Its packages, the TypeScript tools, are in `packages/<name>/` (they extend `@repo/typescript-config/base.json`; shared packages are `@repo/…`, which marks them as internal and never published; tools stay unscoped), and their wrappers live in `home/bin/`.
- `specs/<tool>/PRD.md` holds one spec per tool: why, decisions, plan, Now/Next/Later checklists. No separate requirements file.
- `brew/Brewfile` is the Homebrew list; the setup tool runs `brew bundle --file` on it.

## Rules

- Edit tracked config in `home/`, not in `~`. For a real-file copy edited in `~`, run `chezmoi re-add <file>`.
- Check with `chezmoi diff` and `chezmoi status` (both read-only) before and after a change. Never `chezmoi apply --force`, and never answer chezmoi's "has changed since chezmoi last wrote it" prompt without finding out why (README recipe).
- The repo is public: no work terms or secrets in any file, including specs, examples and test fixtures (see Work terms).
- Before naming a concept in the setup tool, check `specs/setup/glossary.md`: one name per concept. Add the term once a name is settled.
- Keep `specs/setup/lessons-report.md` up to date: when something goes wrong or surprises us, or Aaron corrects the approach, add a dated entry (what happened, then the lesson) in the same turn.
- `~/.config/fish/config.local.fish` holds secrets: never print it. `~/.config/fish/config.fish` is host-only and left to installers.
- Verify shell config changes with a clean-fish snapshot before and after (README, "when a tool rewrites a managed file", step 4).
- Third-party Claude skills and commands are installed on the host, not tracked here.

## Work terms

What counts as a work term, and how the list is kept. The terms themselves never appear in this repo.

- **A work term** is anything that ties a file to Aaron's employer or its work. The categories:
  - the employer, its clients and their projects;
  - repo names;
  - people's names;
  - domain terms: the vocabulary of the work products;
  - hosts, internal URLs and ports;
  - ticket prefixes and branch naming.
- **Ordinary words:** a domain term that's also a common word can be fine on its own and only give work away in combination, or in a work-specific sense. The list marks which terms are forbidden outright and which only in context.
- **The list is private:** kept in Claude memory, never in a tracked file. Drafted from sources rather than recall (the work roadmap and glossary, spec and repo folder names, meeting notes, git remotes), then reviewed by Aaron before it's relied on.
- **When unsure** whether something is a work term, leave it out and ask.
- **The automated check** (planned, `specs/azstack/PRD.md`) runs over the whole repo and reads the forbidden terms from a local, untracked file. Its allowlist is committed but names no terms: path patterns, fingerprints (file, a generic rule id, line) or inline markers. Words allowed everywhere stay in the local file, since listing them would reveal them.
