#!/usr/bin/env bash
# run_as_untrusted.sh — run one tool server as atomaton-untrusted.
#
# The runner starts `atoma` as atomaton-tools, and atoma starts every server as
# its own child. This is the one line that puts the shell server, and every server
# a project adds, on the other uid. `run-environment-setup.ts` runs the setup of the
# pull request's tree through it too.
#
# ## Why sudo rather than a second atoma
#
# The drop has to happen per server and after atoma has read the credentials file:
# atoma reads that file as atomaton-tools, then deletes it, and only then starts
# servers. A whole second atoma would need a second file. `sudo -u` is one
# exec, and the rule that allows it is narrow: atomaton-tools may run commands as
# atomaton-untrusted, and as nobody else.
#
# ## Why the environment travels by name
#
# Ubuntu's sudoers sets `secure_path`, which replaces PATH for the command sudo
# starts. A server is named by a command rather than a path, so without this it
# would be looked up in a PATH it was not launched with. HOME is passed for the
# same reason: it is the runner's, deliberately, and not writable by either tool
# user.
#
# The rest of the environment travels the same way, entry by entry. The wrapper
# cannot ask sudo to preserve it: the grant carries no SETENV, and on the runner
# this was measured on, `sudo -E` there answers "preserving the entire
# environment is not supported, '-E' is ignored" — a dropped `env:` block — and
# `sudo VAR=value command` is refused outright. So each exported entry becomes one
# argument to `env`, which sudo applies after its own filtering and no sudoers
# variant can take away; the child sees what atoma gave the server and nothing
# else. Nothing more is being escalated to: the process receiving it is the
# untrusted user, so no name handed over reaches the credentials of the class it
# just left.
#
# `_` and bash's exported functions are left behind: neither is something a
# server reads, and travelling either one only confuses the next exec.
#
# USER, LOGNAME and XDG_RUNTIME_DIR are the exception to "what atoma gave the
# server": they name the user the process runs as, so they take the destination's
# values, not the caller's. Rootless podman looks up the subuid range from $USER,
# and `newuidmap` refuses a range that belongs to another uid; it also needs a
# runtime directory its own uid owns. The setup step creates
# /run/user/<uid> for the untrusted user. HOME stays the runner's.
# BUN_INSTALL_CACHE_DIR is replaced too, when the run names one for this user.
#
# ATOMATON_UNTRUSTED_USER is left behind: it says "there is a user to drop to",
# and the process receiving it is already that user, with no sudo rule. Carried
# over, `work-tree-git.ts` would try to drop again and every git there would fail.
#
# ## Where there is no second user
#
# `check-live-tools.sh` starts every server of a release candidate, and
# `atomaton-check` starts a pull request's, on a machine where the two users were
# never created. There the variable is unset and the command runs as whoever
# launched the check -- which is correct, because those jobs hold no credential
# for the wrapper to keep away from anything. The variable is set in the agent
# step's environment; a run that reaches a server without it is not a run this
# project starts.
set -euo pipefail

command_name="$1"
shift

# Resolve before any sudo, so a bare command is looked up in the PATH the caller
# passed down rather than in sudo's secure_path. An absolute path resolves to
# itself only when it is executable, which is the property that matters.
resolved=$(command -v "$command_name") || {
  echo "run_as_untrusted: ${command_name} was not found on PATH" >&2
  exit 127
}

if [ -z "${ATOMATON_UNTRUSTED_USER:-}" ]; then
  exec "$resolved" "$@"
fi

# `env -0` separates entries with NUL, so a value holding a newline or an `=`
# still arrives whole; bash exports only valid names, so a leading `-` cannot
# confuse `env`'s option parsing.
declare -a pass_env=()
while IFS= read -r -d '' entry; do
  case "$entry" in
    "_"=* | "BASH_FUNC_"* | "USER="* | "LOGNAME="* | "XDG_RUNTIME_DIR="* | "ATOMATON_UNTRUSTED_USER="*) continue ;;
  esac
  pass_env+=("$entry")
done < <(env -0)
pass_env+=(
  "USER=$ATOMATON_UNTRUSTED_USER"
  "LOGNAME=$ATOMATON_UNTRUSTED_USER"
  "XDG_RUNTIME_DIR=/run/user/$(id -u "$ATOMATON_UNTRUSTED_USER")"
)
# Its own bun cache, for the same reason: the caller's is a directory only the
# caller can write. Later entries win in `env`, so this replaces the one above.
if [ -n "${ATOMATON_UNTRUSTED_BUN_CACHE:-}" ]; then
  pass_env+=("BUN_INSTALL_CACHE_DIR=$ATOMATON_UNTRUSTED_BUN_CACHE")
fi

exec sudo -n -u "$ATOMATON_UNTRUSTED_USER" -- env "${pass_env[@]}" "$resolved" "$@"
