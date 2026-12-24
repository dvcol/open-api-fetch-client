# Architecture

## Generation

The generator calls the pinned Orval Fetch adapter in a temporary directory. It relies on Orval for path encoding, parameters, request bodies and response models. The adapter binds a transport per operation, hides URL helpers and emits a factory grouped by stable resource names. It checks the generated signature and fails on drift. Setup generates temporary fixture clients from the committed test contracts. The fixture compiler checks them against independent consumer expectations. Packed tests compare declarations across route moves and clean consumers. Review the adapter and these expectations together on upgrades. Only the producer needs Orval. Its optional declaration peers are development tools here.

## Runtime

The public runtime exports the transport, the HTTP error and Fetch-based types. It never imports generation code. One client binds one origin, header set and account. The optional session signal spans one sign-in. Each request captures it before reading credentials and uses it alongside its own signal through response decoding. A pending refresh belongs to that instance, sign-in and rejected credential. Each subscriber races its own cancellation signal against the shared rotation. Only an authenticated read with a new credential can be retried, at most once.

The generator trusts response shapes from the selected contract at a single type boundary. The runtime returns JSON by default, preserves response headers and handles empty responses. Represent non-JSON formats, validation, exact identifiers, rate policies and durable sessions in the consumer. Use origin-root paths. Cross-origin operation URLs fail before headers are attached. Redirects fail inside Fetch so a second request cannot inherit a write body or headers. Generated methods resolve only successful response types. `HttpError.response` preserves the body on an unreplayed HTTP error.

## Compatibility

A path move changes the wire request while the declaration remains stable. Synthetic fixtures compare repeated generation, route changes and consumer-visible declarations. The tests also exercise generator failure without replacing a valid output. Treat the runtime and generated call signatures as public API. Publish only through a separately approved release.
