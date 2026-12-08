# azstack: Aaron's own Claude skills, in the dotfiles

Written 2026-12-04. A plan, not built. Covers the stack as a whole and its first skill, `/break`.

## Why

- **One home for his own skills.** Aaron's skills live in a private repo for now, symlinked into `~/.claude/skills/`. azstack moves the agnostic ones into these dotfiles, so they're versioned, installed on every Mac by the setup tool, and usable outside work.
- **After pstack** (Cursor's `cursor/plugins`): a personal stack of skills packaged together. A second, private stack keeps the work-specific skills.
- **The dotfiles are public,** so everything in azstack has to be public-safe.

## Decisions

- **Two stacks** (Aaron, 2026-11-27): azstack holds his own agnostic skills, here; work-specific skills stay in a private stack, never in this repo.
- **Paths go into config, not skill text** (2026-11-27): the specs folder, the task list and the notes vault are read from a user config file, written by a setup command, so a skill's text names no path.
- **A skill moves in once it has settled** after some use (2026-11-27). Prompts to move: a second machine, or wanting the skill outside work.
- **`/break` is the first skill** (Aaron, 2026-12-04): agnostic from the start, so nothing to scrub.
- **The public-safe check covers the whole dotfiles repo,** not only azstack (Aaron, 2026-12-04): any tracked file can leak a work name, as the specs and test fixtures did on 2026-12-04. The local list of forbidden names needs keeping up to date.
- **azstack lives in `skills/` at the repo root** (Aaron, 2026-12-07), beside `packages/` and `specs/`, not in `home/`. chezmoi applies only `home/`, so how the skills reach `~/.claude/skills/` (a chezmoi symlink, the setup tool, or a plugin install) is still to decide.

## What blocks a skill from moving in

- **Separate work from personal.** Only agnostic skills go into azstack; skills that mix both need splitting first.
- **Scrub each skill, examples included:** no work paths, employer, client or project names, people's names or meeting details. Generic examples can stay; check each one before it moves. The existing skills all contain some, in their paths, examples and rules.
- **Paths into config** (Decisions).
- **Packaging.** A plugin, so azstack skills are namespaced and can't shadow a team's skills with the same name.
- **Settled first** (Decisions).
- **The repo's own history.** `main` still has work names from an earlier commit (`specs/setup/lessons-report.md`); to clean up before relying on the repo being public-safe.

## What the modernisation can fix

The `modernise` branch (chezmoi, the setup tool, the pnpm workspace) fits several blockers (Aaron, 2026-12-04: the modernisation could fix these too):

| Blocker                                    | What the modernisation offers                                                                                                                                                                                                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paths into config                          | **chezmoi templates.** A skill's config file is a template; the work paths come from chezmoi's local data (`~/.config/chezmoi/chezmoi.toml`), which never enters the repo. The repo holds only `{{ .specsPath }}`. The strongest fit.                    |
| Scrubbing                                  | **A public-safe check** in `pnpm lint` or the tests: fails when a tracked file contains a forbidden name. The list itself can't be public, so it's read from a local, untracked file. Would have caught the work names written into specs on 2026-12-04. |
| Where the skills live                      | **Decided: `skills/` at the repo root** (Decisions). Needs a change to this repo's rule that skills aren't tracked: that rule was written for third-party skills.                                                                                        |
| Packaging                                  | Possibly a workspace package; mostly a Claude Code plugin question, which chezmoi doesn't help with.                                                                                                                                                     |
| The repo's history                         | The cutover is a natural moment to clean `main`'s history. A git decision for Aaron: it rewrites history.                                                                                                                                                |
| Separate work from personal; settled first | Judgement calls; no tooling fixes these.                                                                                                                                                                                                                 |

Suggested order: templates and the public-safe check first, since they make the rest safe. Both are small and fit planned work: the setup tool already reads chezmoi's config, and the setup PRD's Later list has secrets through chezmoi templates.

## The first skill: `/break`

Pick-up summaries when stepping away. Aaron says he isn't good at taking breaks and doesn't want to forget to wrap up properly. A short pick-up note before a break turned out to be very useful: he can resume a session quickly without asking for a summary. A skill makes stopping cheap, so it happens.

| Call            | When                             | What it gives                                                                                                                                                                        |
| --------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/break`        | a quick step away, a lunch break | a short note: the next step, plus NOTE/WARNING callouts for anything to remember or uncommitted                                                                                      |
| `/break finish` | the end of the working day       | the full version: a done / next / later figure, very short lines, git status in every checkout touched, WARNING for uncommitted or half-done work, NOTE for ideas and open questions |

`/break` takes no argument on purpose: most breaks are quick.

### What makes a good summary

From the end-of-day summary Aaron liked (2026-12-04), especially its done / next / later columns:

- **A three-column done / next / later figure first.** Done in green, next highlighted, later dimmed.
- **Two bullets:** the very next step, and where the plan lives.
- **A WARNING callout** listing uncommitted files per checkout, from `git status` run just before.
- **NOTE callouts** for ideas to pick up and open questions, marked "none blocking" when they are.
- **A one-line sign-off.** No long recap.

### The example

The summary as sent on 2026-12-04, at the end of a day on the setup tool:

````markdown
```figure
 {ok:done}                 {accent:next}                {dim:later}
 ────────────────────  ─────────────────────  ─────────────────────
 setup check + tests   step runner slice 1    slices 2-7
 Turborepo tidy-up     test 1 fails: add an   bootstrap.sh
 runner: imperative    empty run.ts stub      cutover (runbook)
 lessons report                               takes in other langs
```

- **Next step:** in `packages/setup`, add an empty `src/run.ts`, watch test 1 fail on behaviour, make it pass, then tests 2 to 4.
- **Plan:** in `specs/setup/PRD.md`, Now section, "Step runner".

> [!WARNING]
> **Uncommitted:**
>
> - `~/dotfiles-modernise`: `specs/setup/PRD.md`, `specs/setup/step-runner-report.md`, and the new `specs/setup/lessons-report.md` and `packages/setup/src/run.test.ts` (its test fails on purpose).
> - `~/dotfiles`: `claude/CLAUDE.md`, with the quoting rule.

> [!NOTE]
> **Ideas to pick up:**
>
> - **The lessons report as a MOC**, with one short report per lesson.
> - **A `/break` skill** that writes this summary. Noted in memory, not built.
> - **Make this rule global?** It's only in this project's memory for now.

> [!NOTE]
> **Open questions, none blocking:** where the log file goes, where the rerun hashes live, and which real steps come first in slice 5.

Have a good evening.
````

## Now

- [x] Decide where azstack lives in the repo: `skills/` at the root (2026-12-07).

## Next

- [ ] chezmoi template for the skills' config file, with paths from chezmoi's local data.
- [ ] Public-safe check over the whole repo, reading forbidden names from a local, untracked file.
- [ ] Build `/break` and `/break finish`, using the example above.

## Later

- [ ] Update the repo `CLAUDE.md` for `skills/`: the Layout section (only `home/` is applied) and the "skills aren't tracked" rule, written for third-party skills. Its own piece of work (Aaron, 2026-12-07).
- [ ] Install azstack as a plugin, like pstack (Aaron, 2026-12-07: the skills stay in `skills/` at the root; install them the way pstack is installed). pstack is a plugin folder in a marketplace repo, with `skills/`, `agents/`, `docs/` and a `plugin.json`, installed in Claude Code with `/plugin marketplace add <repo>` then `/plugin install <plugin>@<marketplace>`. Namespaced, so its skills can't shadow a team's. Auto-update is off by default for third-party marketplaces. To check when we get here: whether the repo root can be the plugin root with `skills/` where it is, and what the manifest files are.
- [ ] Move other skills in, one at a time, as each settles and is scrubbed.
- [ ] Clean `main`'s history of the work names.
