#!/usr/bin/env bash
# ================= 🏷️ Stable release tags =================
is_release_tag() {
  [[ "$1" =~ ^v[1-9][0-9]*\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
}

has_release_tag() {
  local tag
  while IFS= read -r tag; do
    if is_release_tag "$tag"; then return 0; fi
  done <<< "$1"
  return 1
}
