# Releasing @dvcol/open-api-fetch-client

## Before the first release

1. Confirm the package name, MIT license, public visibility and write access to the `@dvcol` scope. Keep the npm repository field pointed at `dvcol/open-api-fetch-client`.
2. Protect `main` and release tags matching `v*`. Restrict creation of those tags and prevent moving or deleting them. Configure a GitHub environment named `github` for approved releases from `main`. Its release job needs permission to push the release commit and tag atomically. Check repository rules before dispatch.
3. Create the `npm` environment with required reviewers, restrict deployments to trusted release tags and review the exact SHA on approval. Use GitHub-hosted runners. Configure no npm token.
4. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for owner `dvcol`, repository `open-api-fetch-client`, environment `npm` and direct publishing. Set up separate identities for `release.yml` (the reusable workflow's caller) and `publish.yml` (manual retries). Verify both filenames and the environment before enabling each path. New trusted connections expire if left unvalidated for two days, so register each near its first use.
5. If npm requires the package to exist before adding trusted publishers, keep **Skip npm publish** selected. Arrange a separately authorized first publication by the scope owner using an interactive npm login and 2FA, then configure trust for future versions. For this bootstrap, verify the exact tagged checkout with `pnpm run verify`, inspect `open-api-fetch-client.tgz`, and publish only that tarball interactively with `npm publish ./open-api-fetch-client.tgz --access public --ignore-scripts --registry=https://registry.npmjs.org/`. A local bootstrap lacks GitHub provenance. The manifest leaves provenance unset. Both trusted workflow paths explicitly request it. Never add a standing token as a workaround.

## Release flow

Run `pnpm run verify` first. The local rehearsal changes a disposable manifest and stubs read-only Git operations. It creates no real tags or releases.

Start **📦 Release** on `main` and leave the commit field empty. The first stable release always uses `1.0.0`, even if prerelease tags exist. Its notes include all non-merge commits. The patch, minor or major selection takes effect from the second stable release onward. The read-only job checks the branch tip, prepares the release notes, formats the changelog and manifest, and runs all package checks without persisted checkout credentials. It uploads those three files only after the checks pass.

Review the candidate and source SHA before approving the `github` environment. A fresh runner downloads the artifact by ID, checks that only the version may differ in the manifest, verifies the changelog heading and rechecks the remote `main` SHA before the atomic push. This job creates the GitHub release without installing dependencies or running package scripts.

**Skip npm publish** defaults to true. A skipped npm publish still produces the GitHub release. When explicitly unchecked, the dispatch job starts a second Release run on the new tag with the exact commit. The tagged run calls **☁️ Publish** so the workflow identity and provenance refer to the packaged revision. Check the tagged run separately.

Publish checks the event ref and SHA, tag target, main ancestry, package name and version, and a published stable GitHub release. It packs and tests once. Only the environment-protected npm job can request the OIDC token. After approval, the job rechecks the annotated tag target and tarball identity. It uses npm from the pinned Node distribution and publishes the downloaded tarball with public access, explicit provenance and lifecycle scripts disabled. After publishing, check the installed version, npm provenance link and source commit.

## Recovery

- If validation fails, the candidate expires after two days, or `main` advances before the push, start a fresh run on the latest verified revision. Resolve any validation failure first.
- If the push succeeded but GitHub release creation failed, verify the existing tag and recreate only its missing release with the matching changelog section.
- If publishing fails or was skipped, first check whether npm already contains the exact version. When absent, run **☁️ Publish** on the existing tag using the same tag name and full commit SHA. If the UI omits tags, use the GitHub CLI with `--ref` set to the tag. A retry never changes the version or moves a tag.
- If npm already accepted the version, verify its provenance and contents. Fix an incorrect release with a new version.
- When reusing the pattern in another public library, update repository, package, environment, trust and artifact checks together. Keep the package's own validation and peer-install fixtures. Private applications use a separate deployment workflow.
