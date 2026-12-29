import { camel } from 'orval';

interface Operation {
  resource: string;
  method: string;
}

type Naming = 'operationId' | 'resource';
type Aliases = Readonly<Record<string, Operation>>;

const IDENTIFIER = /^[a-zA-Z_$][a-zA-Z_$0-9]*$/u;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor', 'then']);

/** Reject ambiguous or unsafe property names before interpolating source code. */
function identifier(name: string): string {
  if (!IDENTIFIER.test(name) || RESERVED.has(name)) throw new Error(`Invalid API name: ${name}`);
  return name;
}

const HTTP_VERB = /^(?:get|put|post|delete|patch|head|options|trace)(?=[A-Z])/u;
const WORD_START = /^[A-Z]/u;

/** Strip a repeated HTTP verb and tag only at word boundaries. Preserve unrelated operation IDs. */
function shortName(id: string, resource: string): string {
  const operation = camel(id);
  const local = camel(operation.replace(HTTP_VERB, ''));
  const suffix = local.slice(resource.length);
  if (local.startsWith(resource) && WORD_START.test(suffix)) return camel(suffix);
  return operation;
}

interface NamingOptions {
  aliases?: Aliases;
  naming?: Naming;
}

/** Stable names come from a tag and operationId. A URL never supplies an implicit method name. */
function operationName(id: string | undefined, tags: readonly string[] | undefined, { aliases = {}, naming }: NamingOptions): Operation {
  if (id === undefined || id.trim() === '') throw new Error('Every operation needs an operationId');
  const alias = Object.hasOwn(aliases, id) ? aliases[id] : undefined;
  const resource = alias?.resource ?? camel(tags?.[0] ?? '');
  const derived = naming === 'resource' ? shortName(id, resource) : camel(id);
  const method = alias?.method ?? derived;
  return { resource: identifier(resource), method: identifier(method) };
}

/** Model exports use the same symbol as the bound operation. */
function operationSymbol({ resource, method }: Operation): string {
  return identifier(camel(`api-${resource}-${method}`));
}

/** Report collisions before the underlying generator can append a sequence number. */
function register(names: Map<string, Operation>, operation: Operation): string {
  const { resource, method } = operation;
  const name = operationSymbol(operation);
  if (names.has(name)) throw new Error(`Ambiguous operation: ${resource}.${method}. Supply an explicit alias.`);
  names.set(name, operation);
  return name;
}

export { operationName, operationSymbol, register };
export type { NamingOptions, Operation };
