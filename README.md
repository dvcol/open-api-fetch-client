# @dvcol/open-api-fetch-client

Generate a typed resource tree from a trusted local OpenAPI contract. Each client owns its Fetch configuration and optional session. The runtime has no dependencies. The generator is a separate build entry point.

## Generate a client

Use Node 26 and install the matching Orval peer (`8.54.0`) in the project that generates code. Install the runtime package in every project that imports the generated module. The package is unreleased, so use a local tarball for now.

```ts
import { generateClient } from '@dvcol/open-api-fetch-client/generate';

await generateClient({
  input: 'test/contracts/library.json',
  output: 'library.ts',
  aliases: { listHistory: { resource: 'history', method: 'list' } },
});
```

By default, the first tag selects the resource and the operation ID selects the method. URL changes preserve names. Missing IDs, ambiguous names or unsafe aliases fail generation. Supply a valid identifier for each aliased resource and method. Use only reviewed contracts. Generated code is executable and must go through review.

```ts
import { createClient } from './library.ts';

const client = createClient({ baseUrl: 'https://library.example', credentials: 'include' });
const result = await client.history.list('me', { limit: 20 }, { signal: AbortSignal.timeout(5000) });
if (result.status === 200) console.info(result.data.title);
```

Use a separate instance per account and origin. For bearer credentials supply `session.getToken` and an optional async `session.refresh` that installs a rotated token before resolving. Keep secrets and storage in the application. Discard the instance on account changes. A 401 on GET or HEAD can trigger one retry. Concurrent reads can share the same pending refresh. Aborting a caller stops its wait. Writes never replay automatically.

Successful requests return `data`, `headers` and `status`. A non-success response throws `HttpError`. Inspect its `response` for status, headers such as `Retry-After` and the error body. Network and cancellation errors propagate. The default decoder expects JSON. Provide `decode` for custom formats. The contract supplies static types. Applications that require runtime validation must validate decoded values.

Responses are never stored. A browser can wrap a typed method in a query library and pass its signal through. Scope cache keys by account, invalidate affected keys after writes and clear them on logout. See the [browser fixture](fixtures/browser.ts).

## Development

Use Node from `.node-version` and pnpm from `package.json`. While the preset is unpublished, link a built [lint-config checkout](https://github.com/dvcol/lint-config/commit/04911e558d64c0223c54bb819580d7d36c19f935) into the ignored `.local` directory. CI checks out and builds the same revision. For a live link to a sibling checkout, run these commands once.

```sh
pnpm --dir ../lint-config install --frozen-lockfile
pnpm --dir ../lint-config run build
mkdir -p .local
ln -s ../../lint-config .local/lint-config
pnpm install --frozen-lockfile
```

Rebuild the preset after local changes. Keep an existing link in place when reinstalling dependencies.

Run `pnpm run lint`, `pnpm run test:unit` and `pnpm run verify:package` to validate the package.

The TypeScript files in `fixtures/` use source imports and declaration snapshots for local checking. The packed tests install a generator and two runtime consumers in separate temporary projects, type-check the outputs, run Node natively and bundle the browser entry with Vite. Inspect contract diffs under `test/contracts`. After reviewing a public API change, rebuild and pack, then run `pnpm run snapshot:api` and inspect the declaration diff. Upgrade the generator separately from consumer deployments. See [architecture](ARCHITECTURE.md) and [release instructions](RELEASING.md).
