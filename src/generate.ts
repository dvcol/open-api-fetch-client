import type { GeneratorClient, GeneratorMutator, OutputClientFunc } from 'orval';

import type { Aliases, Operation } from './names.ts';

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { generate } from 'orval';

import { operationName, register } from './names.ts';

interface GenerateOptions {
  input: string;
  output: string;
  aliases?: Aliases;
}

// Supply the two-argument Fetch signature directly so no file-scoped transport is imported.
const MUTATOR: GeneratorMutator = {
  name: 'send',
  path: '',
  default: false,
  hasErrorType: false,
  errorTypeName: '',
  hasSecondArg: true,
  hasThirdArg: false,
  isHook: false,
};

/** Bind the transport at client construction, leaving path, query and body generation with Orval. */
const resourceClient: OutputClientFunc = (clients) => ({
  ...clients.fetch,
  client: async (verb, ...args): Promise<GeneratorClient> => {
    const built = await clients.fetch.client({ ...verb, mutator: MUTATOR }, ...args);
    const signature = `export const ${verb.operationName} = async`;
    if (!built.implementation.includes(signature)) throw new Error(`Unexpected Fetch signature for ${verb.operationId}`);
    const implementation = built.implementation
      .replace(signature, `const ${verb.operationName} = (send: Send) => async`)
      .replaceAll('Parameters<typeof send>[1]', 'RequestInit')
      .replaceAll('export const get', 'const get');
    return { ...built, implementation };
  },
});

/** Only expose model types and the bound resource tree. */
function factory(names: Map<string, Operation>): string {
  const groups = new Map<string, string[]>();
  for (const [name, { resource, method }] of names) {
    const methods = groups.get(resource) ?? [];
    methods.push(`${method}: ${name}(send)`);
    groups.set(resource, methods);
  }
  const members = Array.from(groups, ([name, methods]) => `${name}: { ${methods.join(', ')} }`);
  return `
type Send = <Result>(path: string, init: RequestInit) => Promise<Result>;

export function createClient(options: ClientOptions) {
  const send = createTransport(options) as Send;
  return { ${members.join(', ')} };
}
`;
}

/** Generate from a trusted local specification. Do not write partial output on generation failure. */
async function generateClient({ input, output, aliases = {} }: GenerateOptions): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'open-api-'));
  const target = path.join(directory, 'resource.ts');
  const names = new Map<string, Operation>();
  try {
    await generate(
      {
        input: { target: path.resolve(input) },
        output: {
          target,
          mode: 'single',
          client: resourceClient,
          urlEncodeParameters: true,
          // Keep the emitted API stable across route moves and preserve status and headers for callers.
          override: {
            // Omit generator branding and version banners so tool upgrades yield meaningful source diffs.
            header: false,
            // The transport rejects non-2xx responses with HttpError, so only successful statuses resolve.
            fetch: { includeHttpResponseReturnType: true, forceSuccessResponse: true },
            operationName: ({ operationId, tags }) => register(names, operationName(operationId, tags, aliases)),
          },
        },
      },
      process.cwd(),
      { throwOnError: true },
    );
    const moduleSource = await readFile(target, 'utf8');
    const imports = "import { createTransport, type ClientOptions } from '@dvcol/open-api-fetch-client';\n";
    await writeFile(output, imports + moduleSource + factory(names));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export { generateClient };
export type { GenerateOptions };
