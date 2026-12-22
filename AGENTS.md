# Working on open-api-fetch-client

- Use the pinned Node and pnpm versions. Follow [README.md](README.md) for the temporary lint preset link.
- Keep generation in the build entry point. The Fetch runtime must remain independent of generator, framework, storage and cache packages.
- Run the affected lint scripts, unit tests and packed consumer tests after changes. Keep generated fixtures local. Review the API diff before changing the independent type expectations in `fixtures/compatibility.ts`. Rehearse the release CLI only in dry-run mode.
- Use pnpm locally and Turbo for CI dependencies. Pin public GitHub Actions by version tag.
- Write repository scripts and test logic in TypeScript. Run them directly with the pinned Node version. Use package scripts, hook launchers and workflow steps to invoke tools. Keep branching, parsing, file manipulation and validation out of shell commands.

## Choosing between conflicting rules

- Reproduce the conflict with a small example and check the effective configuration. Prefer the idiom that protects correctness, makes control flow clear and fits the target runtime. For example, prefer `async`/`await` over `.then()` chains and keep checks for floating and misused promises.
- Explain every disabled rule, disabled fix, exception and override in a comment beside the setting. Name the concrete problem, the preferred practice and why the scope is appropriate. A reference to a preset or a passing build alone is insufficient.
- Keep the strictest compatible checks. Limit exceptions to the affected files or runtime. Verify a valid example and a failing one so the surrounding protections remain effective.
