# Glossary: the setup tool

Started 2026-12-07 (Aaron offered a glossary after "result", "outcome" and "machine" each caused confusion). One name per concept: check here before naming something new, and add the term when a name is settled.

## The Mac

- **System:** the port to the Mac the tool runs on (`packages/setup/src/system.ts`): run or stream a command, check whether a path exists or is a link, read a file, resolve a hostname. Code never touches the Mac directly; it's handed a `System`. Renamed from "Machine" (Aaron, 2026-12-07), which read as a state machine. `Mac` was considered and turned down the same day: "System" names the port and "this Mac" the computer behind it, and "system-wide" reads better than "Mac-wide". Revisit if comments or specs keep saying "the system" for the computer, or the other way round.
- **Adapter:** one implementation of `System`:
  - `macSystem`: this Mac, through Node and shell commands. Renamed from `realSystem` (Aaron, 2026-12-07): "real" named it by its opposite in the tests, not by what it connects to;
  - `fakeSystem`: canned answers, for tests;
  - `loggingSystem`: wraps another adapter and logs every call, for `--debug`.
- **Home checks:** the checks that read only the home folder (chezmoi, the dotfiles, `~/.ssh`); the CLI tests run them on fake homes. `setup check --only home`.
- **System-wide checks:** the checks that read the whole Mac (Command Line Tools, Homebrew, the Brewfile, mise, Fisher, pnpm, dnsmasq); tested with `fakeSystem`. `setup check --only system`; `systemChecks()`.

## Running setup

- **Step:** one named piece of setup, such as "Homebrew" or "Brewfile": a callback passed to `run.step()`, with its commands written in order.
- **Run:** one go through the steps, created by `createRun()`. It stops at the first failed step or on Ctrl-C.
- **Step runner:** `run.ts`, the code that runs steps and keeps track of them: events, the log file, the account.
- **Bootstrap:** `bootstrap.sh`, the bash script that runs before Node exists (Command Line Tools, the clone, Homebrew, Node, pnpm, the workspace's dependencies), then hands over to `setup`.
- **Dry run:** `setup --dry-run`, run through `dryRunSystem`: reads go to the Mac, commands and writes are printed (`would run:`, `would write:`) instead of made.
- **Already done:** what a step returns when there's nothing to do; it's reported as skipped.
- **Event:** what the runner reports as it goes (`RunEvent`): started, output, skipped, finished, failed, cancelled, interactive-started, interactive-finished.
- **Interactive command:** a command run with `{ interactive: true }`, because it may ask for a password (the Homebrew installer, `sudo`, `chsh`). It gets the real terminal: its output isn't captured, and the runner reports `interactive-started` and `interactive-finished` around it so the display can step aside. Names chosen over "handed-over" and "handed-back", which described the mechanism, not what's happening (Aaron, 2026-12-07).
- **Reporter:** the function that receives events: the Clack display in the CLI (slice 8, not built yet), a recorder in tests.
- **Account:** each step's status at the end of a run that stopped early: finished, skipped, failed, cancelled or not run.
- **Password:** the first step: `sudo -v`, run as an interactive command so the password is typed once. It always asks, even on a rerun with nothing to do (Aaron, 2026-12-07: always ask; improve it later if need be).
- **sudo keep-alive:** `sudo -n -v` every minute after "Password", for the rest of `setup()`, so `sudo`'s cached password doesn't run out mid-run; `-n` never prompts. A failed refresh is logged and the run carries on.
- **Log file:** every event of a run, one timestamped line each, in `~/.local/state/dotfiles-setup/logs/`.
- **Cancelled:** stopped by Ctrl-C (the run's signal aborted); the running command is killed and later steps don't run.

## Results

"Result" means one thing: what something produced, named after what produced it. Not "outcome".

- **`CommandResult`:** one command's exit code, stdout and stderr (`System.run`).
- **`StepResult`:** what a step's callback returns: nothing, or `'already done'`.
- **`RunResult`:** how the whole run went: `{ ok: true }`, or `{ ok: false }` with the reason (`step-failed` or `cancelled`), the account and the log file.

## Kept apart

- **State machine:** only in its XState sense (`state-machine-report.md`). Never the Mac: that's the System.
