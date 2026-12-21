#!/usr/bin/env bash
# Bootstrap only until the verified release is on npm.
set -euo pipefail
export pnpm_config_registry=https://registry.npmjs.org/

root=$(cd "$(dirname "$0")/.." && pwd)
target="$root/.local/lint-config"
revision=66b9efe398ad96fc3e07900a2af3338097300227
mkdir -p "$root/.local"
if [[ -e "$target" || -L "$target" ]]; then
  echo "Already bootstrapped at $target. Move that entry before switching sources." >&2
  exit 1
fi

if [[ -n "${1:-}" ]]; then
  source_dir=$(cd "$1" && pwd)
  test -f "$source_dir/dist/oxlint.js"
  test "$(node -p "require(process.argv[1]).name" "$source_dir/package.json")" = '@dvcol/lint-config'
  ln -s "$source_dir" "$target"
else
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  git init -q "$work"
  git -C "$work" fetch -q --depth=1 https://github.com/dvcol/lint-config.git "$revision"
  git -C "$work" checkout -q --detach "$revision"
  HUSKY=0 pnpm --dir "$work" install --ignore-scripts --frozen-lockfile
  pnpm --dir "$work" run build
  HUSKY=0 pnpm --dir "$work" run pack:tarball
  mkdir "$target"
  tar -xzf "$work/lint-config.tgz" -C "$target" --strip-components=1
fi
