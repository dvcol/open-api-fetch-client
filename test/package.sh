#!/usr/bin/env bash
# Build clients outside the repository so the consumers cannot resolve the generator.
set -euo pipefail
root=$PWD
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
export npm_config_registry=https://registry.npmjs.org/
archive="$root/open-api-fetch-client.tgz"
mkdir -p "$sandbox"/{producer,server,browser}

# Pin each fixture to the same tools as the package under test.
install_fixture() {
  local name=$1
  local directory="$sandbox/$name"
  jq --arg archive "$archive" --arg name "$name" '
    {private:true, type:"module", packageManager,
      dependencies:({(.name):("file:" + $archive)} + (.devDependencies | with_entries(select(
        if $name == "producer" then .key == "orval"
        else (.key == "typescript" or .key == "@types/node" or
          ($name == "browser" and (.key == "@tanstack/query-core" or .key == "vite")))
        end))))}' package.json > "$directory/package.json"
  printf '%s\n' 'autoInstallPeers: false' 'registry: https://registry.npmjs.org/' > "$directory/pnpm-workspace.yaml"
  pnpm --dir "$directory" install --ignore-scripts --reporter=append-only
}

install_fixture producer
cp test/fixtures/generate.ts.txt "$sandbox/producer/generate.ts"
cp test/contracts/*.json "$sandbox/producer/"
(cd "$sandbox/producer" && node generate.ts)

# Type and execute the same generated call in both projects.
for name in server browser; do
  install_fixture "$name"
  project="$sandbox/$name"
  cp test/fixtures/"$name".ts.txt "$project/main.ts"
  jq '.include = ["*.ts"] | .compilerOptions.types = (if $browser then [] else ["node"] end)' \
    --argjson browser "$([[ "$name" == browser ]] && echo true || echo false)" tsconfig.json > "$project/tsconfig.json"
  (
    cd "$project"
    node --input-type=module -e '
      import assert from "node:assert/strict";
      for (const id of ["orval", "react"]) assert.throws(() => import.meta.resolve(id), {code:"ERR_MODULE_NOT_FOUND"});'
    pnpm exec tsc --declaration --emitDeclarationOnly --outDir types
    if grep -riE 'orval|/generate|/dist/' types node_modules/@dvcol/open-api-fetch-client/dist --include='*.d.ts'; then
      echo "Implementation detail in public declarations" >&2
      exit 1
    fi
    node main.ts
  )
done

compare_api() {
  local name=$1
  local emitted="$sandbox/$2/types/$name.d.ts"
  local snapshot="test/snapshots/$name.d.ts.txt"
  if [[ "${3:-}" == --update ]]; then
    mkdir -p test/snapshots
    cp "$emitted" "$snapshot"
  else
    diff -u "$snapshot" "$emitted"
  fi
}
diff -u "$sandbox/server/types/library.d.ts" "$sandbox/server/types/moved.d.ts"
diff -u "$sandbox/server/types/library.d.ts" "$sandbox/browser/types/library.d.ts"
compare_api library server "${1:-}"
compare_api records browser "${1:-}"
printf '%s\n' '<script type="module" src="/main.ts"></script>' > "$sandbox/browser/index.html"
pnpm --dir "$sandbox/browser" exec vite build
