# Releasing @dvcol/open-api-fetch-client

Use the [shared workflows](https://github.com/dvcol/ci-tools) and the release tools in `package.json`. Pin the setup action and both reusable workflows to the same exact ci-tools version. Review updates together before a release.

1. Protect the `github` environment for main and the `npm` environment for version tags. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `dvcol/open-api-fetch-client`, workflow `publish.yml` and environment `npm`. If npm requires an existing package, arrange an explicitly authorized first publish of the tested tarball before enabling trusted publishing.
2. Run `pnpm run verify`. Preview the first release with `pnpm run release --first-release --dry-run`. For later releases use `pnpm run release --release-as patch --dry-run` with the intended increment.
3. Dispatch **Release** from main and select **first** once to keep `1.0.0`. After that choose patch, minor or major. The approved workflow generates the changelog and annotated tag, checks the package and creates the GitHub release. **Skip npm publish** defaults to on.
4. To publish an approved release, dispatch **Publish** against its version tag or clear **Skip npm publish** in the release request. The workflow tests the packed artifact before npm approval. The publishing job uses pnpm with provenance and no lifecycle scripts. Retry publication on the same tag only if the version is absent from npm.

No personal npm token is required in CI.
