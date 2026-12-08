#!/bin/bash
# Sets a Mac up from nothing to the point where `setup` can run, then hands
# over to it: only what has to happen before Node exists. Each step is skipped
# when it's already done, so it's safe to run again. Arguments go to `setup`
# (for example --dry-run).
#
# On a fresh Mac:
#   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/aaronmcadam/dotfiles/main/bootstrap.sh)"
set -euo pipefail

# The repo this script is in, or ~/dotfiles when it was fetched with curl.
if [ -f "${BASH_SOURCE[0]:-}" ]; then
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
else
  repo="$HOME/dotfiles"
fi
pnpm="$HOME/Library/pnpm/bin/pnpm"

step() { printf '\n\033[1m→ %s\033[0m\n' "$1"; }

# git comes with the Command Line Tools. Their installer is a dialog that
# returns straight away, so stop here and ask for a rerun.
if ! xcode-select -p >/dev/null 2>&1; then
  step "Installing the Command Line Tools"
  xcode-select --install
  echo "Finish the install in the dialog, then run this again."
  exit 1
fi

# https: there's no SSH key yet (`setup` makes one).
if [ ! -d "$repo/.git" ]; then
  step "Cloning the dotfiles into $repo"
  git clone https://github.com/aaronmcadam/dotfiles.git "$repo"
fi

if [ ! -x /opt/homebrew/bin/brew ]; then
  step "Installing Homebrew"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
fi
eval "$(/opt/homebrew/bin/brew shellenv)"

# From pnpm's own installer (see specs/setup/PRD.md). Under zsh it writes its
# PATH block to zsh's config; fish gets pnpm from main.fish. pnpm brings the
# repo's Node too: `devEngines.runtime` in package.json pins it, and the
# install below downloads it. (mise installs the global Node later, in `setup`.)
if [ ! -x "$pnpm" ]; then
  step "Installing pnpm"
  curl -fsSL https://get.pnpm.io/install.sh | sh -
fi

step "Installing the workspace's dependencies"
"$pnpm" --dir "$repo" install --frozen-lockfile
echo "The repo's Node: $("$pnpm" --dir "$repo" exec node --version)"

exec "$pnpm" --dir "$repo" run setup "$@"
