# Would Effect help the setup tool?

Written 2026-12-04, after Aaron asked: whether the Effect library would help with the stateful code, and then how exactly it would help. Not a decision yet; the PRD links here.

## Short answer

- **`setup check`: little gain.** It's read-only and short: a list of reads behind the `Machine` port, already covered by plain async functions and a fake adapter.
- **The action steps: possibly a real gain,** mainly from Effect's interruption and cleanup handling. Long steps (`brew bundle`, `mise install`) make Ctrl-C mid-step the normal case.
- **Proposal:** keep `check` plain. Spike the step runner with Effect as an experiment, compare it with `gwc`'s hand-written version, and decide then.

## Where Effect would help

### 1. Ctrl-C and cleanup (the main gain)

In `gwc`, Ctrl-C is handled by hand: a signal handler, killing the running child process, printing the undo commands, exiting with code 130. Three tests in `packages/git-create-worktree/src/create-worktree.failure.test.ts` cover it ("it stops within a second and exits with code 130", "it prints the undo commands on stderr and leaves stdout empty", "the interrupted post-setup command is no longer running").

In Effect, Ctrl-C interrupts the running work. Anything acquired with a release step (a child process, a spinner holding the terminal, a temporary file) is released, in reverse order, whether the step succeeded, failed or was interrupted part-way.

```ts
// Sketch from memory of Effect's API; not checked against the current version.
const brewBundle = Effect.acquireRelease(
  spawn('brew', ['bundle', '--file', brewfile]), // start the process
  (child) => kill(child), // always runs: done, failed or Ctrl-C
)
```

### 2. The account after a failure

The PRD asks for "which steps finished, which failed, which didn't run". In Effect each step's outcome is a value: success, a typed failure (for example `NotInstalled` or `CommandFailed`), or interrupted, and the runner builds the account from those values. Plain TypeScript does the same with try/catch and a results list, in about 20 lines; `gwc` already does.

### 3. Ports and adapters

`Context.Tag` (the port) and `Layer` (the adapter) are Effect's built-in version of what `packages/setup/src/machine.ts` does by hand: the `Machine` type, `realMachine`, and a fake in tests. Tidier with many services; with one port, little to gain.

### 4. Timeouts and elapsed time

"Say what a step is waiting on, with elapsed time" is `Effect.timeout` and `Effect.timed`. Plain code needs an `AbortController` and a timer: more lines, not hard.

## Summary

| Need                        | Plain TypeScript                    | Effect             |
| --------------------------- | ----------------------------------- | ------------------ |
| Ctrl-C mid-step, cleanup    | hand-written (`gwc` needed 3 tests) | built in           |
| Finished / failed / not run | results list, about 20 lines        | outcomes as values |
| Swap the real Mac for fakes | `Machine` type (done)               | `Layer`            |
| Timeouts, elapsed time      | `AbortController` and a timer       | one function each  |

## Costs

- **A different way of writing TypeScript:** generator functions (`Effect.gen`, `yield*`), `Effect` return types everywhere, and a learning curve. Every function it touches changes shape.
- **The two tools would read differently.** Allowed (Decisions: builds on what `gwc` proved, not on its structure), but a cost when switching between them.
- **A large dependency** for a tool that otherwise uses four small libraries.

## Facts and inferences

- **Facts:** the `gwc` Ctrl-C handling and its three tests; the `Machine` port in `packages/setup`; the PRD's requirements for an account after failure and visible waiting.
- **Inferences, not checked:** how much code Effect would save, and the API in the sketch. Both are from memory of Effect's design; the current docs and version need checking before a spike.

## Proposal

1. Keep `check` as plain async functions behind the `Machine` port.
2. Build the step runner plain first, `gwc`-style. Only if Ctrl-C cleanup of running processes gets hard to get right (see the PRD), spike it (ordered steps, stop on failure, the account, Ctrl-C, log file) with Effect, after reading its current docs.
3. Compare it with `gwc`'s runner on: lines of code, how Ctrl-C cleanup reads, and how tests fake the machine.
4. Adopt it (and move `check` onto it) only if it's clearly simpler. Revisit sooner if `check` starts needing timeouts or concurrency.
