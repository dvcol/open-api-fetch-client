# Releasing @dvcol/open-api-fetch-client

Run **Release** manually from `main`. Leave **Skip npm publish** checked for a GitHub-only release. The [shared workflow](https://github.com/dvcol/ci-tools) calculates the version from Conventional Commits since the last reachable stable `vX.Y.Z` tag. A fix or performance change bumps the patch, a feature bumps the minor, and a breaking change bumps the major. With no releasable commits, the workflow stops before tagging.

The first release is `1.0.0`. Run `pnpm run verify` and preview the changelog with `pnpm run release --release-as 1.0.0 --dry-run`. The shared workflow calls this repository's `release` script with the calculated version and reads the notes from `release:changelog`. The package tests check the packed name and version against the checkout and the exact tag in `RELEASE_REF` before the release is pushed and again before npm publication.

Publish lint-config first. Replace the temporary preset link with the registry dependency, remove `lint-config-ref` and verify a frozen installation from a clean checkout.

Keep the `github` environment restricted to `main` and `npm` to `v*.*.*` tags. Manual dispatch is the only approval. Once the package exists on npm, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `dvcol/open-api-fetch-client`, workflow `publish.yml` and environment `npm`. The first upload requires a separately authorized bootstrap with the verified tarball.

For an existing trusted publisher, clear **Skip npm publish** or run **Publish** on the exact release tag. The workflow compares the tested tarball with the checkout and tag before the OIDC job publishes it publicly with provenance. Retry on that same tag only if the version is absent from npm.
