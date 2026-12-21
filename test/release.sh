#!/usr/bin/env bash
# ================= 🧪 Release rehearsal =================
set -euo pipefail

# Restrict npm version changes to a disposable manifest. No remote, credentials or tags.
root=$PWD
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
export RUNNER_TEMP="$sandbox"
cd "$sandbox"
ulimit -f 2048
printf '%s\n' '{"name":"@dvcol/open-api-fetch-client","version":"1.0.0"}' > package.json
export GITHUB_REPOSITORY=dvcol/open-api-fetch-client GITHUB_REF=refs/tags/v1.0.0
export GITHUB_SHA=1111111111111111111111111111111111111111
export released=false duplicate=false on_main=true
export checkout="$GITHUB_SHA" target="$GITHUB_SHA"
other=2222222222222222222222222222222222222222

# Model only the read-only Git operations used by both scripts.
git() {
  case "$1" in
    tag)
      if [[ "${prerelease:-false}" == true ]]; then echo v1.0.0-rc.1; fi
      if [[ "$released" == true ]]; then echo v1.0.0; fi
      ;;
    show-ref) [[ "$duplicate" == true || ( "$released" == true && "$4" == refs/tags/v1.0.0 ) ]] ;;
    log)
      [[ "$2" == --no-merges ]] || exit 1
      printf '%s\n' "$4" > "$RUNNER_TEMP/range"
      echo '- feat: example (1111111)'
      ;;
    rev-parse)
      case "$2" in
        HEAD) echo "$checkout" ;;
        'refs/tags/v1.0.0^{commit}') echo "$target" ;;
        *) echo "Unexpected ref $2" >&2; exit 1 ;;
      esac
      ;;
    merge-base) [[ "$on_main" == true ]] ;;
    *) echo "Unexpected git command $1" >&2; exit 1 ;;
  esac
}
export -f git

reject() {
  if bash "$@" > "$sandbox/rejected.log" 2>&1; then
    echo "Expected failure from $*" >&2
    exit 1
  fi
}

prepare="$root/scripts/prepare-release.sh"
check="$root/scripts/check-release.sh"
reject "$prepare" invalid
printf '## Existing notes\n' > CHANGELOG.md
bash "$prepare" minor
grep -Fxq HEAD range
grep -Fxq '## Existing notes' CHANGELOG.md
grep -Fxq '## v1.0.0' CHANGELOG.md
grep -Fxq -- '- feat: example (1111111)' "$RUNNER_TEMP/notes.md"

# A prerelease tag alone must still leave the first stable version at 1.0.0.
printf '## Existing notes\n' > CHANGELOG.md
prerelease=true bash "$prepare" major
grep -Fxq HEAD range
grep -Fxq '## v1.0.0' CHANGELOG.md
reject "$check" v1.0.0-rc.1 "$GITHUB_SHA"
grep -Fq 'Invalid tag' rejected.log

# Rehearse a moved tag, a stale checkout and a retry of the original release.
bash "$check" v1.0.0 "$GITHUB_SHA"
target="$other" reject "$check" v1.0.0 "$GITHUB_SHA"
grep -Fq 'Tag does not point to this commit' rejected.log
checkout="$other" reject "$check" v1.0.0 "$GITHUB_SHA"
grep -Fq 'Wrong checkout' rejected.log
reject "$check" v1.0.0 "$other"
grep -Fq 'Wrong workflow ref or commit' rejected.log
bash "$check" v1.0.0 "$GITHUB_SHA"
reject "$check" v1.1.0 "$GITHUB_SHA"
reject "$check" v1.0.0 HEAD
grep -Fq "full commit SHA" rejected.log
GITHUB_REF=refs/heads/main reject "$check" v1.0.0 "$GITHUB_SHA"
on_main=false reject "$check" v1.0.0 "$GITHUB_SHA"
reject "$check" v0.9.0 "$GITHUB_SHA"
grep -Fq 'Invalid tag' rejected.log

# Once the initial tag exists the selected increment and changelog range take effect.
export released=true
prerelease=true bash "$prepare" patch
grep -Fxq 'v1.0.0..HEAD' range
grep -Fxq '## v1.0.1' CHANGELOG.md
grep -Fxq '## v1.0.0' CHANGELOG.md
reject "$check" v1.0.0 "$GITHUB_SHA"
grep -Fq 'Package version' rejected.log
released=false reject "$prepare" major
grep -Fq 'first release must be 1.0.0' rejected.log
duplicate=true reject "$prepare" patch
grep -Fq 'already exists' rejected.log
echo "🧪 Release rehearsal passed."
