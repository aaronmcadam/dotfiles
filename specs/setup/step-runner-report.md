# Step runner: ideas for later, and why the plain version came first

Written 2026-12-04, while planning the step runner. Aaron asked me not to copy `gwc`'s structure and to suggest better alternatives where they make sense. He then chose plain, imperative steps for now (Aaron, 2026-12-04): he doesn't want to reimplement Terraform, likes seeing the commands in the code as they are, and, since this is a personal project, would rather evolve it in small steps than make big changes; declarative is good in general, but imperative wins for now. He asked for the alternatives to be kept here.

## Chosen for now: imperative steps with a small helper

One plain function that reads top to bottom, with the commands written in it. A `step()` helper does the repetitive parts: the label and elapsed time, events for the Clack reporter, the log file, stopping at the first failure, and the account (finished, failed, not run).

```ts
export async function setup(run: Run, machine: Machine, source: string) {
  await run.step('Homebrew', async () => {
    if (machine.exists('/opt/homebrew/bin/brew')) {
      return 'already done'
    }
    await run.exec('/bin/bash', ['-c', INSTALL_HOMEBREW], { interactive: true })
  })

  await run.step('Brewfile', async () => {
    await run.exec('/opt/homebrew/bin/brew', ['bundle', '--file', `${source}/brew/Brewfile`])
  })
}
```

- Skipping is an `if` inside each step. A step that can "exit 0 but not be done" checks again at its end, also as a plain `if`.
- A reporter is passed into `run`, as in `gwc`: events come from inside the step callbacks, which an async generator can't yield from.
- `setup check` keeps its own checks.
- Improves on `gwc`: one helper instead of six hand-written blocks, each repeating the same bookkeeping.

## Ideas kept for later

### 1. Steps that describe the state you want (declarative)

Each step says what "done" looks like and how to get there; the runner converges on it, as chezmoi and Ansible do.

```ts
// Sketch, not built.
const steps: Step[] = [
  {
    label: 'Homebrew',
    done: (m) => m.exists('/opt/homebrew/bin/brew'),
    fix: (m) => m.exec('/bin/bash', ['-c', INSTALL_HOMEBREW], { interactive: true }),
  },
]
```

- **Gains:** "check again after the fix" comes for free on every step; the step list is data, so it can be listed, filtered (`--only`) and tested as a whole.
- **Costs:** the commands move into fields, away from a top-to-bottom read; a small engine to write and learn. Heading towards "reimplementing Terraform".
- **Sign to revisit:** many steps repeating the same "if done, return; run; check again" shape by hand.

### 2. `setup check` and `setup` as one step list in two modes

With declarative steps, `check` runs only each step's `done` (report), and `setup` runs `done` then `fix` (converge). One definition per step instead of a check in `checks.ts` and a step in the runner.

- **Gains:** a check and its step can't drift apart.
- **Costs:** needs idea 1 first.
- **Sign to revisit:** the same test written twice, once in `checks.ts` and once inside a step, or the two disagreeing.

### 3. The runner yields events (async generator)

```ts
// Sketch, not built.
for await (const event of run(steps, machine, { signal })) {
  draw(event) // the CLI, with Clack; a test collects events into an array
}
```

- **Gains:** no reporter object; tests compare an array of events; the result is the last event; cleanup on Ctrl-C sits in the generator's `finally`.
- **Costs:** only fits when the runner loops over a step list (idea 1). With imperative callbacks, events come from inside the callbacks, which can't yield for the generator around them.
- **Sign to revisit:** if idea 1 is adopted, adopt this with it.

### 4. Effect

Covered in `effect-report.md`. Under Managing complexity (PRD): start plain, reach for it when its sign appears. Slices 3 and 4 (Ctrl-C mid-step, handing the terminal to a password prompt) are where that sign would show.

## Directions not taken in this phase

Two avenues worth exploring later, set aside for the MVP (Aaron, 2026-12-04): not traps to avoid, but signposts, directions rejected for this phase. Both came up while planning: not reimplementing Terraform, and the step helper drifting towards GitHub Actions.

- **Towards Terraform:** a convergence engine, with steps as descriptions of the state you want (idea 1, taken all the way).
- **Towards GitHub Actions:** `step()` growing into a small task engine: conditions, retries, outputs passed between steps, parallel steps, a config file.

For the MVP, `step()` does only the label, elapsed time and latest output line, the log file, stopping at the first failure, and the account afterwards. Everything else stays ordinary TypeScript: a condition is an `if` around the `await`, a value a later step needs is a variable, a retry is a loop inside the step. The steps are plain code; `step()` only reports on them.

**Signpost:** a request that only `step()` could fulfil means the project is heading down one of these avenues. That's a decision to make on purpose, not by drift.

## How these could come in, one small change at a time

1. Plain imperative steps (now).
2. If steps repeat the same guard shape: move the guard into `step()` options (`done`), keeping the commands in the function. A half-step towards idea 1.
3. If the checks and steps duplicate each other: idea 1 and 2 together, then idea 3.
4. If Ctrl-C or the password hand-over gets hard: spike Effect on that part only.

## A playground for these ideas

Instead of changing the real tool, each direction could be tried as a sibling package next to it: `setup-ts-effect`, `setup-ts-xstate`, a declarative take, and so on, kept side by side to compare (Aaron, 2026-12-04; PRD, Later). The tool in use stays plain until one of them clearly wins.

## Facts and inferences

- **Facts:** `gwc`'s six hand-written step blocks and its reporter (`packages/git-create-worktree/src/create-worktree.ts`, `reporter.ts`); `setup check`'s separate checks (`packages/setup/src/checks.ts`); an async generator can't yield from inside a callback it calls.
- **Inferences:** that the declarative version would be shorter once there are many steps, and that the steps will repeat the guard shape often enough to show the sign. Neither is measured.
