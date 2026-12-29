import type { GeneratorClient, GeneratorMutator, GeneratorVerbOptions, GetterParam, OutputClientFunc } from 'orval';

import type { NamingOptions, Operation } from './names.ts';

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { generate } from 'orval';

import { operationName, register } from './names.ts';

interface GenerateOptions extends NamingOptions {
  input: string | Readonly<Record<string, unknown>>;
  output: string;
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

const PATH_BINDINGS = new Set(['send', 'options']);

/** Avoid collisions with the bound transport, request options and other arguments. */
function pathAliases(verb: GeneratorVerbOptions): Map<string, string> {
  const used = new Set(verb.props.map((prop) => prop.name));
  const aliases = new Map<string, string>();
  for (const { name } of verb.params) {
    if (PATH_BINDINGS.has(name)) {
      let alias = `${name}Path`;
      while (used.has(alias)) alias += 'Path';
      used.add(alias);
      aliases.set(name, alias);
    }
  }
  return aliases;
}

/** Rename local path arguments before Orval builds the URL helper and the request signature. */
function bindPath(verb: GeneratorVerbOptions, route: string): { verb: GeneratorVerbOptions; route: string } {
  const aliases = pathAliases(verb);
  if (aliases.size === 0) return { verb, route };
  let template = route;
  for (const [name, alias] of aliases) {
    template = template.replaceAll(`\${${name}}`, `\${${alias}}`);
  }

  /** Preserve parameter types, defaults and encoding metadata. */
  function rename<Parameter extends Pick<GetterParam, 'name' | 'definition' | 'implementation'>>(param: Parameter): Parameter {
    const name = aliases.get(param.name);
    if (name === undefined) return param;
    return {
      ...param,
      name,
      definition: param.definition.replace(param.name, name),
      implementation: param.implementation.replace(param.name, name),
    };
  }
  const params = verb.params.map(rename);
  const props = verb.props.map((prop) => (prop.type === 'param' ? rename(prop) : prop));
  return { verb: { ...verb, params, props }, route: template };
}

/** Bind the transport at client construction, leaving path, query and body generation with Orval. */
const resourceClient: OutputClientFunc = (clients) => ({
  ...clients.fetch,
  client: async (verb, options, ...args): Promise<GeneratorClient> => {
    const pathBindings = bindPath(verb, options.route);
    const built = await clients.fetch.client({ ...pathBindings.verb, mutator: MUTATOR }, { ...options, route: pathBindings.route }, ...args);
    const signature = `export const ${verb.operationName} = async`;
    if (!built.implementation.includes(signature)) throw new Error(`Unexpected Fetch signature for ${verb.operationId}`);
    const implementation = built.implementation
      .replace(signature, `const ${verb.operationName} = (send: $Send) => async`)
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
type $Send = <Result>(path: string, init: RequestInit) => Promise<Result>;

export function createClient(options: $ClientOptions) {
  const send = createTransport(options) as $Send;
  return { ${members.join(', ')} };
}
`;
}

/** Generate from a trusted local specification. Do not write partial output on generation failure. */
async function generateClient({ input, output, ...naming }: GenerateOptions): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'open-api-'));
  const target = path.join(directory, 'resource.ts');
  const names = new Map<string, Operation>();
  try {
    await generate(
      {
        input: { target: typeof input === 'string' ? path.resolve(input) : structuredClone(input) },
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
            operationName: ({ operationId, tags }) => register(names, operationName(operationId, tags, naming)),
          },
        },
      },
      process.cwd(),
      { throwOnError: true },
    );
    const moduleSource = await readFile(target, 'utf8');
    const imports = "import { createTransport, type ClientOptions as $ClientOptions } from '@dvcol/open-api-fetch-client';\n";
    await writeFile(output, imports + moduleSource + factory(names));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export { generateClient };
export { operationName, operationSymbol } from './names.ts';
export type { GenerateOptions };
