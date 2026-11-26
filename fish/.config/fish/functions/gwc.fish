function gwc --description "Create a new git worktree"
    if test (count $argv) -eq 0
        echo "Usage: gwc <branch-name>"
        return 1
    end
    set -l worktree_dir (git create-worktree -b $argv[1])
    # The tool can succeed without printing a path (for example with --help),
    # and `cd` with an empty argument would go somewhere unexpected.
    and test -n "$worktree_dir"
    and cd $worktree_dir
end
