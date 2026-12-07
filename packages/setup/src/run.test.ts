// The step runner's bookkeeping: what each step reports, and the account of
// the run. Step callbacks here only resolve or throw; commands come later.
import { describe, expect, test } from 'vitest'
import { createRun, type RunEvent } from './run.ts'

function recorded() {
  const events: RunEvent[] = []
  return { events, reporter: (event: RunEvent) => events.push(event) }
}

describe('step', () => {
  test("a step that returns 'already done' is reported as skipped, and the next step runs", async () => {
    const { events, reporter } = recorded()
    const run = createRun(['Homebrew', 'Brewfile'], reporter)
    let brewfileRan = false

    await run.step('Homebrew', async () => 'already done')
    await run.step('Brewfile', async () => {
      brewfileRan = true
    })

    expect(events).toContainEqual({ type: 'skipped', step: 'Homebrew', reason: 'already done' })
    expect(brewfileRan).toBe(true)
  })
})
