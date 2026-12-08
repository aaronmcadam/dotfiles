function azwt --description "Create a new git worktree"
    # The azwt program (~/bin/azwt) handles all arguments. A program can't
    # change its parent shell's folder, so this function does the `cd` into
    # the path it prints.
    set -l worktree_dir (command azwt $argv)
    set -l code $status
    # The program can succeed without printing a path (for example with
    # --help), and `cd` with an empty argument would go somewhere unexpected.
    if test $code -eq 0; and test -n "$worktree_dir"
        cd $worktree_dir
    end
    # The program's own exit code, so `azwt --help` succeeds.
    return $code
end
