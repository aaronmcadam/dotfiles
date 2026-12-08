// `azdot`: set this Mac up from the dotfiles (`azdot setup`), or report whether
// it matches them (`azdot check`). `~/bin/azdot` runs this with the repo's Node.
import { resolve } from 'node:path'
import { Command, Option } from 'commander'
import { runCheck, type CheckOptions } from './check.ts'
import { runSetup, type SetupOptions } from './setup.ts'

const repo = resolve(import.meta.dirname, '../../..')

const program = new Command('azdot').description(
  'Set this Mac up from the dotfiles, and check that it matches them.',
)

program
  .command('setup')
  .description('Set this Mac up from the dotfiles: installs, links and configures.')
  .option('--dry-run', 'print the commands and writes each step would make; change nothing')
  .option('--debug', 'log each command run and file read, and what came back (on stderr)')
  .action(async (opts: SetupOptions) => {
    process.exitCode = await runSetup(opts)
  })

program
  .command('check')
  .description('Report whether this Mac matches the dotfiles. Changes nothing.')
  .option('--home <dir>', 'home folder to check', process.env.HOME)
  .option('--source <dir>', 'the dotfiles repo', repo)
  .option('--shells <file>', 'the list of allowed login shells', '/etc/shells')
  .option('--login-shell <path>', 'the login shell (default: read with dscl)')
  .option('--fish <path>', 'where fish is installed', '/opt/homebrew/bin/fish')
  .option('--json', 'print the results as JSON (for tests)')
  .option('--debug', 'log each command run and file read, and what came back (on stderr)')
  .addOption(
    new Option('--only <group>', 'check only the home folder or only system-wide').choices([
      'home',
      'system',
    ]),
  )
  .action(async (opts: CheckOptions) => {
    process.exitCode = await runCheck(opts)
  })

await program.parseAsync()
