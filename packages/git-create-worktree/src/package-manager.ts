import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type PackageManager = {
  name: 'pnpm' | 'yarn' | 'bun' | 'npm'
  installCommand: string
}

const lockfiles: Array<[string, PackageManager['name']]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
]

// Picks the package manager from the lockfile in `folder`. Returns
// `undefined` when the folder has no `package.json` or lockfile.
export function detectPackageManager(folder: string): PackageManager | undefined {
  for (const [lockfile, name] of lockfiles) {
    if (existsSync(join(folder, lockfile))) {
      return { name, installCommand: `${name} install` }
    }
  }
  if (existsSync(join(folder, 'package.json'))) {
    return { name: 'npm', installCommand: 'npm install' }
  }
  return undefined
}
