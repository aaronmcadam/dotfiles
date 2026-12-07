# Lessons learned: modernising the dotfiles

Started 2026-12-04 (Aaron asked for a lessons-learned report, kept up to date). Covers the `modernise` branch: chezmoi, mise, the pnpm and Turborepo workspace, and the setup tool. Lessons carried over from `gwc` are in the PRD; this file is for what we've learned since. Newest entries go at the end of each section, dated.

Each entry: what happened, then the lesson.

**Open idea** (Aaron, 2026-12-04, to pick up after his break): turn this file into a map of content (MOC) that links to one short report per lesson.

## Tools

- **Turbo replayed stale results** (2026-12-04). After editing `home/` or `packages/typescript-config/base.json`, `pnpm test` and the type check were cache hits. Turbo hashes only a package's own files unless told otherwise. Lesson: list files outside the package in `inputs` (`$TURBO_ROOT$/home/**`, now in `packages/setup/turbo.json`), and use a transit node so a shared config package's changes reach its dependents. After any cache config change, edit a file and check for a cache miss.
- **`pnpm test -- --force` passed `--force` to Vitest**, not turbo (2026-12-04). Lesson: `pnpm test --force`.
- **`process.exit()` can cut off piped stdout on macOS** (2026-12-04). Lesson: set `process.exitCode` and let the program end.
- **Temp folders on macOS sit behind a link**: `/var` → `/private/var` (2026-12-04). Paths compared in tests didn't match. Lesson: `realpathSync` the temp folder first.
- **zsh doesn't split a variable into words** (2026-12-04): a variable holding a command and its flags ran as one argument. Lesson: a shell function, or the arguments written out.
- **oxfmt rewrites markdown** (2026-12-04): aligns tables, writes `*x*` as `_x_`, leaves prose wrapping alone. Scripted edits that matched the old text then failed. Lesson: after `pnpm format`, reread a file before editing it again.
- **pnpm has a read-only dependency check** (2026-12-04): `--config.verify-deps-before-run=error` exits 1 when `node_modules` doesn't match the lockfile and installs nothing. Tested on a throwaway workspace first. Lesson: search a tool's settings for a read-only mode before writing a check by hand.
- **TypeScript 7 still recommends `nodenext`** (2026-12-04); only `node10` and `classic` were removed. Lesson: check the release notes before acting on a remembered warning.
- **`node:vfs` can't fake the Mac** (2026-12-04): it's in-process only, so the real `chezmoi` or `brew` never see it. Lesson: fake at the port (the `System` adapter), not the file system.
- **A rollback command nearly deleted `config.local.fish`** and broke on names with spaces (2026-12-04, caught in review). Lesson: exclude secrets files by name, and use NUL-separated lists for anything that deletes.
- **Listr2 can't hand the terminal to a password prompt** (2026-12-04, from its docs): it takes over stdout, and Ctrl-C always exits with 127. Lesson: for `sudo`, `chsh` and the Homebrew installer, a plain loop with the terminal handed over stays in our control.
- **Turborepo runs any language** through a `package.json` wrapper (2026-12-04, from its docs clone); native support is experimental and only for Go, Rust and Python.
- **macOS `sed` has no `\b` word boundary** (2026-12-07): a rename with `sed -i '' 's/\bX\b/Y/g'` changed nothing and reported no error. Lesson: use `perl -pi -e` for word-boundary replacements, and grep afterwards.
- **A prompt can hide behind a spinner two ways** (2026-12-07, tried on a throwaway fake home): `chezmoi apply` asks before overwriting a file changed since it last wrote it. Without `--no-tty` it opens `/dev/tty`, so in a real terminal it would ask under the spinner; with `--no-tty` it reads stdin, and tinyexec leaves stdin open, so it waited forever. Lesson: non-interactive commands get no stdin (`stdio: ['ignore', …]`), so a prompt fails at once, and tools that open the terminal themselves need their no-terminal flag.

## Testing

- **A test that fails because the module doesn't exist proves little** (2026-12-04, step runner slice 1). Lesson: add an empty stub first, so the test fails on the behaviour it describes.
- **Real tools on fake homes catch what fakes miss** (2026-12-04): the CLI tests run real chezmoi with `HOME` set to a temp folder; the system-wide checks use the fake adapter. Real-tool drift is left to `pnpm smoke` and `--debug`, first run at the cutover.
- **A method added to satisfy a type can skip the wrapper's job** (2026-12-07): adding `exec` to `System`, I gave `loggingSystem` a pass-through that logged nothing, and only listed it as a gap. Aaron: a logging machine that doesn't log? Lesson: when a new method lands on a wrapper, it does what the wrapper is for, with a test, in the same change.
- **A list kept by hand drifted on its first chance** (2026-12-07): `setupSteps` repeats each `run.step()` label; adding two steps, my scripted edit of the list didn't match after oxfmt had wrapped it, and nothing noticed. Found by reading the file. Lesson: when a value is written twice, add the test that compares them in the same change (now: the started steps equal `setupSteps`).
- **Test-first for every step turned into ceremony** (2026-12-07): each one-command step got a fake test that restated its command string, plus canned answers, stand-ins and a fake-timer wrapper; Aaron felt it was getting overcomplicated. Lesson: test what decides (the runner, the checks, a step's conditions); a step that only runs a command is checked by hand with `--debug` and the log. Review at the end of slice 5.
- **We built `setup` bottom-up and never saw it run** (2026-12-07): `setup check` was spiked inline first and went well; for `setup` I went straight to test-driving layers (runner, port and adapters, fakes, a fake test per step), against Aaron's "simplest inline version first". Every decision was made against fakes, each step grew a check, a guard, options and canned answers, and Aaron found it overengineered. Lesson: spike the thing end to end and run it before layering; for a setup script the real test is a fresh machine with checks before and after, not fakes of each command. Prior art says the same: thoughtbot's `laptop`, Strap, Molecule, Test Kitchen.
- **Homebrew refuses formulae from untrusted taps** (2026-12-07): `brew install openai/tools/tart` tapped `openai/tools` and trusted the `tart` formula, then stopped: its dependency `softnet` comes from the same tap, and Homebrew refused it until `brew trust` (the formula or the whole tap). Lesson: a third-party tap now needs an explicit trust step; the Brewfile and the bootstrap will hit it too for any tap they use.

## Working together

- **No work names in a public repo** (2026-12-04): I named a work project and the employer in specs and test fixtures. Scrubbed, saved to memory; still in `main`'s history from an earlier commit, to fix later. Lesson: check fixtures and examples too, not only prose.
- **Run `git status` before saying something is uncommitted** (2026-12-04): Aaron often commits on his own.
- **Paraphrase Aaron in specs, don't quote chat** (2026-12-04): I pasted chat fragments verbatim, typos included. The rule existed in another project's memory but not this one. Lesson: project memory doesn't travel; rules that apply everywhere go in the global `CLAUDE.md` (now `home/CLAUDE.md`, and the live `~/dotfiles/claude/CLAUDE.md` until the cutover).
- **`gwc` proved the approach, not the structure** (2026-12-04): my first step-runner plan copied `gwc`'s shape. Lesson: carry the lessons forward and suggest the clearer way where there is one.
- **The clearer way isn't always the bigger one** (2026-12-04): I proposed declarative steps; Aaron chose imperative steps for now, to see the commands in the code and evolve the project in small steps. Lesson: keep the bigger ideas in a report with the sign that would bring them back, and build the plain version.
- **Directions not taken are signposts, not traps** (2026-12-04): "towards Terraform" and "towards GitHub Actions" are avenues to explore later, set aside for this phase.
- **Tools are for when things get complex** (2026-12-04): Effect, XState and neverthrow each have a report and a sign in the PRD's Managing complexity section, not an up-front spike.
- **A pick-up note makes resuming easy** (2026-12-04): a short `> [!NOTE]` reminding Aaron of an idea before a break helped more than a long recap. Lesson: when he steps away, end with a diagram, very short lines and NOTE/WARNING callouts. A `/break` skill could do this (an idea, not built).
- **An unclear go-ahead isn't approval for a whole plan** (2026-12-04): Aaron asked to keep the work-term categories in `CLAUDE.md`, and I read it as approval for everything pending; I also moved three other rules and deleted their memories, which he hadn't approved yet. He kept them. Lesson: when a short reply could cover more than one pending change, do the clearly meant part and ask about the rest.
- **Drafting the work-terms list from sources found leftovers** (2026-12-07): scanning the repo against the list turned up a work ticket prefix in an example branch name, in a spec and a test fixture, missed by the earlier check from recall. Replaced with a generic prefix. Lesson: check against the reviewed list, not memory of it.
