#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
installed_root="$HOME/.agents/skills"

# The browser backend is the only selection that changes the managed skill set.
# It comes from the caller, the environment, or the selection setup recorded in
# the generated env file. Nothing is inferred from the OS or from installed state.
browser_selection=""
requested_skills=()

usage() {
  cat <<'EOF'
Usage: scripts/check-repo.sh [--browser aside|browser-use|both|none] [--skill NAME]...

Verifies that the managed skills selected for this host match the repository.
Without --skill it checks every managed skill and reports every mismatch before
exiting, including the differing relative paths and reasons. With one or more
--skill options it checks only those named skills; the browser selection is still
enforced. The comparison requires python3. This script checks installed/global
equality only; run npm run check:manifest for the repository checksums and
executable modes.

  --browser BACKEND  Browser skill selection for this host (default: $ASTACK_BROWSER,
                     else the ASTACK_BROWSER line in $ASTACK_HOME/env.sh, else
                     aside). aside and both verify the managed aside-browser
                     skill; browser-use and none do not verify aside-browser.
                     All selections verify opencode-browse unless scoped out.
                     Legacy values keep recorded hosts working.
  --skill NAME       Check only this managed skill. Repeatable. NAME must be a
                     directory under skills/ and must be selected by the browser
                     backend when it is aside-browser.

Exit status: 0 verified, 1 mismatch, 2 usage error.
EOF
}

usage_error() {
  printf 'ERROR: %s\n' "$*" >&2
  usage >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --browser)
      [[ $# -ge 2 ]] || usage_error "--browser requires a value"
      browser_selection=$2
      shift
      ;;
    --browser=*) browser_selection=${1#--browser=} ;;
    --skill)
      [[ $# -ge 2 && -n $2 ]] || usage_error "--skill requires a non-empty skill name"
      requested_skills+=("$2")
      shift
      ;;
    --skill=*)
      [[ -n ${1#--skill=} ]] || usage_error "--skill requires a non-empty skill name"
      requested_skills+=("${1#--skill=}")
      ;;
    -h|--help) usage; exit 0 ;;
    *) usage_error "unknown argument: $1" ;;
  esac
  shift
done

if [[ -z $browser_selection ]]; then
  browser_selection=${ASTACK_BROWSER:-}
fi
if [[ -z $browser_selection ]]; then
  env_file="${ASTACK_HOME:-$HOME/.local/share/astack}/env.sh"
  if [[ -r $env_file ]]; then
    browser_selection=$(sed -n 's/^export ASTACK_BROWSER="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$env_file" | head -n 1)
  fi
fi
browser_selection=${browser_selection:-aside}

case "$browser_selection" in
  aside|browser-use|both|none) ;;
  *) printf 'ERROR: unknown browser selection: %s (expected aside, both, none or legacy browser-use)\n' "$browser_selection" >&2; exit 2 ;;
esac

# The retired browser-use skill is no longer in the managed set. Legacy backend
# names are accepted so recorded selections remain valid: aside and both select
# the managed Aside skill; browser-use and none omit it. opencode-browse
# remains selected independently for task-owned isolated browsing.
browser_selected=()
case "$browser_selection" in
  aside|both) browser_selected=(aside-browser) ;;
  browser-use|none) : ;;
esac

in_list() {
  local needle=$1 candidate
  shift
  for candidate in "$@"; do
    [[ $candidate == "$needle" ]] && return 0
  done
  return 1
}

is_browser_selected() {
  in_list "$1" ${browser_selected[@]+"${browser_selected[@]}"}
}


# Build and validate the check scope before touching the installed tree. A named
# browser skill outside the selected backend is a usage conflict, not a silent
# pass: the browser selection still decides which browser skills this host owns.
scope=()
if [[ ${#requested_skills[@]} -gt 0 ]]; then
  for name in ${requested_skills[@]+"${requested_skills[@]}"}; do
    if [[ $name == */* || $name == . || $name == .. ]]; then
      usage_error "invalid managed skill name: $name"
    fi
    if [[ ! -d "$repo_root/skills/$name" ]]; then
      usage_error "unknown managed skill: $name"
    fi
    if in_list "$name" ${scope[@]+"${scope[@]}"}; then
      continue
    fi
    scope+=("$name")
  done
  for name in ${scope[@]+"${scope[@]}"}; do
    if [[ $name == aside-browser ]] && ! is_browser_selected "$name"; then
      usage_error "--skill $name conflicts with --browser $browser_selection; $name is not selected"
    fi
  done
else
  for source_skill in "$repo_root"/skills/*; do
    [[ -d "$source_skill" ]] || continue
    scope+=("$(basename "$source_skill")")
  done
fi

if ! command -v python3 >/dev/null 2>&1; then
  printf 'ERROR: python3 is required to compare skill trees\n' >&2
  exit 2
fi

tree_helper="$repo_root/scripts/trees-equal.py"
if [[ ! -f $tree_helper ]]; then
  printf 'ERROR: missing helper: %s\n' "$tree_helper" >&2
  exit 2
fi

problems=0
checked=0
problem() {
  problems=$((problems + 1))
  printf 'ERROR: %s\n' "$*" >&2
}

print_tree_line() {
  local line=$1
  case "$line" in
    *": missing from right") line="${line%: missing from right}: missing from installed copy" ;;
    *": only in right") line="${line%: only in right}: only in installed copy" ;;
  esac
  printf '  %s\n' "$line" >&2
}

for name in ${scope[@]+"${scope[@]}"}; do
  source_skill="$repo_root/skills/$name"
  installed_skill="$installed_root/$name"
  if [[ $name == aside-browser ]] && ! is_browser_selected "$name"; then
    if [[ -e $installed_skill || -L $installed_skill ]]; then
      printf 'NOT SELECTED: %s (--browser %s); installed copy left untouched\n' "$name" "$browser_selection"
    else
      printf 'NOT SELECTED: %s (--browser %s)\n' "$name" "$browser_selection"
    fi
    continue
  fi

  checked=$((checked + 1))
  if [[ ! -d $installed_skill ]]; then
    problem "missing global skill: $installed_skill"
    continue
  fi
  tree_output=""
  if ! tree_output=$(python3 "$tree_helper" --report "$source_skill" "$installed_skill" 2>&1); then
    problem "global skill differs: $name"
    if [[ -n $tree_output ]]; then
      while IFS= read -r line; do
        print_tree_line "$line"
      done <<< "$tree_output"
    fi
  fi
done

if [[ $problems -gt 0 ]]; then
  printf 'ERROR: %d problem(s) found (checked %d skill(s); browser: %s)\n' \
    "$problems" "$checked" "$browser_selection" >&2
  exit 1
fi

if [[ ${#requested_skills[@]} -gt 0 ]]; then
  printf 'PASS: named repository skills match shared global skills (browser: %s)\n' "$browser_selection"
else
  printf 'PASS: repository skills match shared global skills (browser: %s)\n' "$browser_selection"
fi
