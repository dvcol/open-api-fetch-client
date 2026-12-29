# @dvcol/open-api-fetch-client

Generate a typed resource tree from a trusted local OpenAPI contract. Each client owns its Fetch configuration and optional session. The runtime has no dependencies. The generator is a separate build entry point.

## Generate a client

Use Node 26 and install the matching Orval peer (`8.54.0`) in the project that generates code. Install the runtime package in every project that imports the generated module.

```ts
import { generateClient } from '@dvcol/open-api-fetch-client/generate';

await generateClient({
  input: 'test/contracts/library.json',
  output: 'library.ts',
  aliases: { listHistory: { resource: 'history', method: 'list' } },
});
```

Pass a file path for contracts with relative file references. If the build already prepares a complete, trusted OpenAPI document, pass the object as `input`. The generator clones it on each call, so you can reuse it. Keep references within the document and apply any service-specific corrections before calling the generator.

Build tools can import `operationName(operationId, tags, options)` and `operationSymbol(operation)` from the same `/generate` entry point to look up resource methods and generated type names.

The default query serializer sends null as the text `null`. Set `nullQuery: 'empty'` for APIs that require an empty value. Omitted values still leave the key out.

For APIs with extra wire conventions, mark only the affected inline schemas before generation.

- On a path parameter occupying a whole segment, `x-omit-if-null: true` omits the segment and its slash when the argument is null. Use `x-preserve-commas: true` to keep CSV separators literal while encoding other reserved characters.
- On an otherwise empty JSON schema, `x-undefined: true` represents an absent payload. An optional request body keeps its argument position for request options. An unmarked `{}` still means unconstrained JSON.

By default, the first tag selects the resource and the operation ID selects the method. URL changes preserve names. Missing IDs, ambiguous names or unsafe aliases fail generation. Supply a valid identifier for each aliased resource and method. Use only reviewed contracts. Generated code is executable and must go through review.

```ts
import { createClient } from './library.ts';

const client = createClient({ baseUrl: 'https://library.example', credentials: 'include' });
const result = await client.history.list('me', { limit: 20 }, { signal: AbortSignal.timeout(5000) });
if (result.status === 200) console.info(result.data.title);
```

Set `naming: 'resource'` to shorten operation IDs that repeat the first tag. With the tag `books`, `getBooksSummary` becomes `books.summary`. The default keeps `books.getBooksSummary`. Explicit aliases take precedence in either mode. A collision stops generation before replacing the output.

Use a separate instance per account and origin. For bearer credentials supply `session.getToken` and an optional async `session.refresh` that installs a rotated token before resolving. Keep secrets and storage in the application. Discard the instance on account changes. A 401 on GET or HEAD can trigger one retry. Concurrent reads can share the same pending refresh. Aborting a caller stops its wait. Writes never replay automatically. Fetch rejects redirects, including when a caller requests automatic following. Use the final endpoint URL.

For a long-lived client, return the active account's AbortSignal from `session.getSignal`. Keep that signal stable across token refreshes. Abort it on logout or account replacement, then provide a fresh signal for the next sign-in. The transport combines it with each request's signal and stops waiting immediately on cancellation. A custom fetcher or decoder can still finish its own work. The transport discards its late result or error. Cancelling one caller leaves other refresh subscribers active.

Successful requests return `data`, `headers` and `status`. A non-success response throws `HttpError`. Inspect its `response` for status, headers such as `Retry-After` and the error body. Network and cancellation errors propagate. The default decoder expects JSON and returns `undefined` for an empty body. Provide `decode` for custom formats. The contract supplies static types. Applications that require runtime validation must validate decoded values.

Responses are never stored. A browser can wrap a typed method in a query library and pass its signal through. Scope cache keys by account, invalidate affected keys after writes and clear them on logout. See the [browser fixture](fixtures/browser.ts).

## Development

Use Node from `.node-version` and pnpm from `package.json`.

```sh
pnpm install --frozen-lockfile
```

Run `pnpm run lint`, `pnpm run test:unit` and `pnpm run verify:package` to validate the package.

Installation builds the generator and writes sample clients to `fixtures/generated/`. If you skipped install scripts, run `pnpm run setup:fixtures`. Commit the inputs in `test/contracts/` and the consumer expectations in [compatibility.ts](fixtures/compatibility.ts). Keep generated fixtures local.

`pnpm run lint:fixtures` checks the generated models, method arguments and response types against those expectations. `pnpm run verify:package` installs the tarball in separate generator, server and browser projects. It checks repeatable generation, compares emitted declarations across a route move, runs the server and bundles the browser with Vite. These checks cover the exercised API. Review changes to other public exports separately.

See [architecture](ARCHITECTURE.md) and [release instructions](RELEASING.md).
