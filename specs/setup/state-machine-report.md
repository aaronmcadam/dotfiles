# Would XState help the setup tool?

Written 2026-12-04, after Aaron suggested XState to model the setup run as a state machine. Not a decision yet; the PRD links here. A companion to `effect-report.md`: the two solve different problems, so they aren't alternatives.

## Short answer

- **`setup check`: no state machine to model.** It's a list of reads, each giving a result.
- **The action run: a possible fit,** if the runner grows branches (steps that depend on other steps, retries, pausing for password prompts, resuming after a failure). If it stays a straight line, a loop and a results list (as in `gwc`) are probably enough.
- **Proposal:** add XState as a third candidate in the step-runner spike, next to plain TypeScript and Effect, and compare all three on the same runner.

## Where the state is

`check` has none. The action run does:

```mermaid
stateDiagram-v2
  [*] --> checking
  checking --> running: preconditions ok
  checking --> refused: something unmet
  running --> running: step done / skipped
  running --> failed: step fails
  running --> interrupted: Ctrl-C
  running --> waiting: step asks for a password
  waiting --> running: prompt answered
  running --> finished: last step done
```

The states come from the PRD's requirements: preconditions first, stop on failure with an account of each step, Ctrl-C, and steps that hand the terminal to a password prompt.

## What XState would give

- **States and transitions written down as data.** "What can happen after Ctrl-C during a password prompt?" is answered by the machine's definition, not by reading loops and flags. Stately's visualiser can draw it.
- **Model-based testing.** XState's graph tools can list every path through the machine (fail at each step, interrupt at each step), so tests cover combinations that are easy to forget by hand. The most interesting part for this tool.
- **Outside events as events.** Ctrl-C, a prompt finishing or a step's output arrive as events sent to the machine, not as signal handlers changing shared variables.

## What it doesn't give

XState models which state the run is in. It doesn't stop the running `brew` process or give the terminal back on Ctrl-C. That cleanup is what Effect is designed for (`effect-report.md`); with XState it's still written by hand, as `gwc` does today.

## Compared

| Need                                                 | Plain TypeScript                    | Effect             | XState                     |
| ---------------------------------------------------- | ----------------------------------- | ------------------ | -------------------------- |
| Which state the run is in                            | variables and a loop                | values and fibers  | explicit, as data          |
| Every path tested                                    | written by hand                     | written by hand    | generated from the machine |
| Ctrl-C: stop the child process, release the terminal | hand-written (`gwc` needed 3 tests) | built in           | hand-written               |
| Finished / failed / not run                          | results list                        | outcomes as values | final states and context   |
| Fits a straight-line runner                          | yes                                 | yes                | more setup than needed     |

## Costs

- **Another dependency and way of writing code:** machine definitions, actors, events. A fair amount of setup for what may be a straight line.
- **The two tools would read differently.** Allowed (Decisions: builds on what `gwc` proved), but a cost when switching between them.
- **Two libraries if combined with Effect.** Possible, but both would need to earn their place.

## Facts and inferences

- **Facts:** `check` is a list of independent reads (`packages/setup/src/checks.ts`); `gwc` runs its steps with a loop and a results list; the PRD's requirements for the run (preconditions, account after failure, Ctrl-C, password prompts).
- **Inferences, not checked:** that the runner will stay mostly linear; how much test code model-based testing would save; XState's current API and graph tools. From memory of XState's design; its current docs and version need reading before a spike.

## Proposal

1. Keep `check` as plain async functions behind the `Machine` port.
2. Only if the plain runner grows branches (see the PRD): build the same runner three ways: plain (`gwc`-style), Effect, XState. The runner: ordered steps, stop on failure, the account, Ctrl-C, a step that hands over the terminal for a password.
3. Compare on: how Ctrl-C cleanup reads, how the failure account reads, how the tests read (and whether generated paths find a case the hand-written tests missed), and lines of code.
4. Revisit sooner if the runner's requirements grow branches: step dependencies, retries or resuming.
