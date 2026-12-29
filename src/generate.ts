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
  nullQuery?: 'empty' | 'literal';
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

type ResponseType = GeneratorVerbOptions['response']['types']['success'][number];

/** An empty JSON schema admits any value. Only a marked placeholder means no payload. */
function absent(schema: unknown): boolean {
  return typeof schema === 'object' && schema !== null && 'x-undefined' in schema && schema['x-undefined'] === true;
}

function responseType(response: ResponseType): ResponseType {
  if (!absent(response.originalSchema)) return response;
  if (response.value !== 'unknown') throw new Error(`Expected an empty response schema for status ${response.key}`);
  return { ...response, value: 'undefined' };
}

/** Keep the optional body slot so callers can pass request options in their usual position. */
function payloads(verb: GeneratorVerbOptions): GeneratorVerbOptions {
  const { body, response } = verb;
  const { success, errors } = response.types;
  const types = { success: success.map((entry) => responseType(entry)), errors: errors.map((entry) => responseType(entry)) };
  const schema = 'content' in body.originalSchema && body.originalSchema.content?.['application/json']?.schema;
  if (!absent(schema)) return { ...verb, response: { ...response, types } };
  if (!body.isOptional || body.definition !== 'unknown') throw new Error(`Expected an optional empty body for ${verb.operationId}`);
  const props = verb.props.map((prop) => {
    if (prop.type !== 'body') return prop;
    const argument = `${prop.name}?: undefined`;
    return { ...prop, definition: argument, implementation: argument };
  });
  return { ...verb, props, response: { ...response, types } };
}

function segment(name: string, schema: unknown): string | undefined {
  if (typeof schema !== 'object' || schema === null) return undefined;
  const omit = 'x-omit-if-null' in schema && schema['x-omit-if-null'] === true;
  const commas = 'x-preserve-commas' in schema && schema['x-preserve-commas'] === true;
  if (!omit && !commas) return undefined;
  const encoded = `encodeURIComponent(String(${name}))${commas ? ".replaceAll('%2C', ',')" : ''}`;
  if (omit) return `\${${name} === null ? '' : '/' + ${encoded}}`;
  return `/\${${encoded}}`;
}

/** Orval still encodes ordinary fields. Replace only whole segments after resolving local argument names. */
function segments(verb: GeneratorVerbOptions, route: string): string {
  const parts = route.split('/');
  const replacements = new Map<string, string>();
  for (const param of verb.params) {
    // Orval 8.54 carries the schema on the resolved parameter but omits it from GetterParam.
    const value = segment(param.name, 'originalSchema' in param ? param.originalSchema : undefined);
    if (value !== undefined) {
      const slot = `\${${param.name}}`;
      if (!parts.includes(slot)) throw new Error(`Expected a full segment for ${verb.operationId}.${param.name}`);
      replacements.set(slot, value);
    }
  }
  if (replacements.size === 0) return route;
  return parts
    .slice(1)
    .map((part) => replacements.get(part) ?? `/${part}`)
    .join('');
}

const MISSING = -1;
const NULL_QUERY = /\b(?<item>value|v|subValue) === null \? 'null' :/gu;

/** Orval 8.54 hardcodes the null literal in its Fetch URL helper. Keep the change local to that helper. */
function emptyQuery(implementation: string, operationId: string): string {
  const start = implementation.indexOf('const normalizedParams = new URLSearchParams()');
  const end = implementation.indexOf('const stringifiedParams =', start);
  const serializer = implementation.slice(start, end);
  const updated = serializer.replaceAll(NULL_QUERY, "$<item> === null ? '' :");
  if (start === MISSING || end === MISSING || updated === serializer) throw new Error(`Unexpected Fetch query serializer for ${operationId}`);
  return implementation.slice(0, start) + updated + implementation.slice(end);
}

/** Apply opt-in wire conventions before binding the instance transport. */
function resourceClient(nullQuery: GenerateOptions['nullQuery']): OutputClientFunc {
  return (clients) => ({
    ...clients.fetch,
    client: async (verb, options, ...args): Promise<GeneratorClient> => {
      const bound = bindPath(verb, options.route);
      const route = segments(bound.verb, bound.route);
      const built = await clients.fetch.client({ ...payloads(bound.verb), mutator: MUTATOR }, { ...options, route }, ...args);
      const signature = `export const ${verb.operationName} = async`;
      if (!built.implementation.includes(signature)) throw new Error(`Unexpected Fetch signature for ${verb.operationId}`);
      let source = built.implementation;
      if (nullQuery === 'empty' && verb.queryParams) source = emptyQuery(source, verb.operationId);
      const implementation = source
        .replace(signature, `const ${verb.operationName} = (send: $Send) => async`)
        .replaceAll('Parameters<typeof send>[1]', 'RequestInit')
        .replaceAll('export const get', 'const get');
      return { ...built, implementation };
    },
  });
}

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
async function generateClient({ input, output, nullQuery, ...naming }: GenerateOptions): Promise<void> {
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
          client: resourceClient(nullQuery),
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
