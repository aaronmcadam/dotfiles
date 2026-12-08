# Use fish_add_path for idempotent, de-duplicated PATH
fish_add_path /opt/homebrew/bin /opt/homebrew/sbin
fish_add_path $HOME/bin "$HOME/Library/Application Support/bob/nvim-bin"

# pnpm, from its own installer. Here rather than in the installer's block in
# config.fish: on a fresh Mac it runs under zsh and writes zsh's config instead.
set -gx PNPM_HOME $HOME/Library/pnpm
fish_add_path $PNPM_HOME/bin

# mise: language versions from ~/.config/mise/config.toml. Activation puts
# them ahead of Homebrew's on PATH, and switches them per project.
test -x /opt/homebrew/bin/mise; and /opt/homebrew/bin/mise activate fish | source

set -gx SHELL "/opt/homebrew/bin/fish"

set -U fish_greeting # disable greeting
set -U fish_key_bindings fish_vi_key_bindings

set -gx VISUAL nvim
set -gx EDITOR nvim
set -gx GIT_EDITOR nvim
set -gx AWS_SDK_LOAD_CONFIG 1
# Configure lazy git configuration directory.
set -gx CONFIG_DIR ~/.config/lazygit

# Disable Husky git hooks
set -gx HUSKY 0

# https://github.com/ajeetdsouza/zoxide
zoxide init fish | source

# https://starship.rs/
starship init fish | source

# atuin
atuin init fish | source

# aliases and abbrs
source ~/.config/fish/aliases.fish

# include local settings and overrides
if test -e ~/.config/fish/config.local.fish
  source ~/.config/fish/config.local.fish
end
