#!/usr/bin/env bash
# ================= 🏷️ Release identity =================
set -euo pipefail

# shellcheck source=scripts/release-tag.sh
source "$(dirname "$0")/release-tag.sh"

tag=$1
commit=$2

fail() {
  echo "$1" >&2
  exit 1
}

# Reject arbitrary Git revision expressions before resolving the input.
is_release_tag "$tag" || fail 'Invalid tag'
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'Expected a full commit SHA'
[[ "$GITHUB_REPOSITORY" == dvcol/open-api-fetch-client ]] || fail 'Unexpected repository'
[[ "$GITHUB_REF" == "refs/tags/$tag" && "$GITHUB_SHA" == "$commit" ]] || fail 'Wrong workflow ref or commit'

# Require a release on main, matching the runner, checkout, tag and npm manifest.
[[ "$(git rev-parse HEAD)" == "$commit" ]] || fail 'Wrong checkout'
[[ "$(git rev-parse "refs/tags/$tag^{commit}")" == "$commit" ]] || fail 'Tag does not point to this commit'
git merge-base --is-ancestor "$commit" origin/main || fail 'Release is outside main'
[[ "$(node -p "require('./package.json').name")" == '@dvcol/open-api-fetch-client' ]] || fail 'Wrong package'
[[ "$(node -p "require('./package.json').version")" == "${tag#v}" ]] || fail 'Package version differs from the tag'
