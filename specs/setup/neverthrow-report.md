# Would neverthrow help the setup tool?

Written 2026-12-04, after Aaron said: neverthrow is worth considering if error handling becomes a pain. Not a decision yet; the PRD links here. A companion to `effect-report.md` and `state-machine-report.md`.

## Short answer

- **`setup check`: nothing to gain today.** Its checks don't throw: every outcome, failures included, is already a value (`{ step, state, detail }`).
- **The action steps: a possible fit** if their failures multiply and try/catch starts spreading. Both packages already use the idea neverthrow packages up, results as values, written by hand.
- **Proposal:** keep plain results. Reach for neverthrow if error handling becomes a pain (signs below); if Effect is adopted for other reasons, it covers this too, so neverthrow would not be added on top.

## What it is

A small library of `Result<T, E>` values: `ok(value)` or `err(error)`, with `ResultAsync` for promises. Results chain (`map`, `andThen`, `mapErr`, `match`), so a sequence of steps stops at the first `err` without try/catch, and each function's possible failures are part of its type.

```ts
// Sketch from memory of neverthrow's API; not checked against the current version.
const result = await installTools() // ResultAsync<Installed, NotInstalled | CommandFailed>
  .andThen(() => applyDotfiles()) // skipped if installTools failed
  .mapErr((error) => describe(error))

result.match(
  (done) => report(done),
  (failure) => reportFailure(failure),
)
```

## How errors are handled today

- **`setup`:** the checks never throw. `machine.run` returns the exit code instead of throwing on failure, and each check turns it into a state (`done`, `missing`, `drifted`, `skipped`). The one try/catch is in the real adapter's `resolves`, turning a failed DNS lookup into `false`.
- **`gwc`:** a hand-written result type, `CreateWorktreeResult`: `{ ok: true, … }` or `{ ok: false, reason: 'unmet-preconditions' | 'step-failed' | 'cancelled', … }`. Each step returns `true` or `false`, and `createWorktree` has six `return failed(step)` blocks, one per step. One try/catch, around a step's output, for when Ctrl-C stops the command.

So both already treat failures as values. neverthrow would replace the hand-written union and the repeated `if (!ok) return failed(step)` blocks with library types and chaining.

## Where it would help

- **Chaining steps.** `andThen` stops at the first failure, replacing the repeated `return failed(step)` checks. (The `gwc` PRD already plans a different fix for those: a list of steps run by one loop.)
- **Typed failures per step.** `NotInstalled`, `CommandFailed`, `NeedsPassword`, `Interrupted` in each step's signature, so the failure account can be checked by the compiler for every kind.
- **Async without try/catch.** `ResultAsync.fromPromise` wraps calls that do throw (file reads, DNS, a library) at the edge, in the adapter.

## Where it wouldn't

- **The checks:** already values; nothing throws.
- **Ctrl-C and cleanup:** neverthrow is only about results. Stopping a running process and releasing the terminal stay hand-written (Effect's strength, `effect-report.md`).
- **Which state the run is in:** XState's area (`state-machine-report.md`).

## Compared

| Need                                 | Plain (today)               | neverthrow     | Effect   |
| ------------------------------------ | --------------------------- | -------------- | -------- |
| Failures as values                   | hand-written unions         | `Result<T, E>` | built in |
| Stop a sequence at the first failure | a loop or `if (!ok) return` | `andThen`      | built in |
| Failures in each function's type     | if written out by hand      | yes            | yes      |
| Ctrl-C cleanup                       | hand-written                | hand-written   | built in |
| Size and learning cost               | none                        | small          | large    |

## Costs

- **A dependency and a style** that spreads: once a function returns a `Result`, its callers handle `Result`s too.
- **Easy to drop a result unhandled** unless a lint rule catches it. neverthrow has an ESLint plugin for that; whether oxlint can run it is unchecked.
- **Overlaps with Effect.** Adopting both would be redundant.

## Facts and inferences

- **Facts:** the try/catch and result types found in both packages (above, from `packages/setup/src/machine.ts` and `packages/git-create-worktree/src/create-worktree.ts`); the six `return failed(step)` blocks; the `gwc` PRD's plan to replace them with a list of steps.
- **Inferences, not checked:** neverthrow's current API (the sketch), its lint plugin working with oxlint, and how much code it would save. From memory; its current docs and version need reading first.

## Proposal

1. Keep plain results: check states, and a hand-written union for the runner's outcome, as in `gwc`.
2. Reach for neverthrow if error handling becomes a pain: try/catch spreading through the steps, failure kinds that are hard to keep track of, or the account after a failure missing a kind of failure the compiler could have caught.
3. If Effect is adopted for Ctrl-C cleanup, use its typed errors instead; don't add neverthrow as well.
