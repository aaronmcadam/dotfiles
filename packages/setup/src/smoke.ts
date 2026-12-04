// `pnpm smoke`: run each real command the checks call, read-only, and confirm
// its output still has the shape the checks and their fakes assume. Not part of
// `pnpm test`: it reads this Mac. First run at the cutover.
import { resolve } from 'node:path'
import pc from 'picocolors'
import { realMachine } from './machine.ts'
import { shapes } from './shapes.ts'

const results = await shapes(realMachine, {
  home: resolve(process.env.HOME ?? ''),
  source: resolve(import.meta.dirname, '../../..'),
})
const mark = { ok: pc.green('✓'), unexpected: pc.red('✗'), 'not installed': pc.dim('-') }
const width = Math.max(...results.map((r) => r.tool.length))
for (const r of results) {
  console.log(
    `${mark[r.state]} ${r.tool.padEnd(width)}  ${r.state === 'ok' ? pc.dim(r.state) : `${r.state}: ${r.detail}`}`,
  )
}
const unexpected = results.filter((r) => r.state === 'unexpected').length
console.log(
  unexpected === 0
    ? pc.green('\nEvery tool answers in the shape the checks expect.')
    : `\n${unexpected} tool(s) answer differently: update the check and its fake to match.`,
)
process.exitCode = unexpected === 0 ? 0 : 1
