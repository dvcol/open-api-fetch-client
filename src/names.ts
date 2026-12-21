import { camel } from 'orval';

interface Operation {
  resource: string;
  method: string;
}

type Aliases = Readonly<Record<string, Operation>>;

const IDENTIFIER = /^[a-zA-Z_$][a-zA-Z_$0-9]*$/u;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor', 'then']);

/** Reject ambiguous or unsafe property names before interpolating source code. */
function identifier(name: string): string {
  if (!IDENTIFIER.test(name) || RESERVED.has(name)) throw new Error(`Invalid API name: ${name}`);
  return name;
}

/** Stable names come from a tag and operationId. A URL never supplies an implicit method name. */
function operationName(id: string | undefined, tags: readonly string[] | undefined, aliases: Aliases): Operation {
  if (id === undefined || id.trim() === '') throw new Error('Every operation needs an operationId');
  const alias = Object.hasOwn(aliases, id) ? aliases[id] : undefined;
  const resource = alias?.resource ?? camel(tags?.[0] ?? '');
  const method = alias?.method ?? camel(id);
  return { resource: identifier(resource), method: identifier(method) };
}

/** Report collisions before the underlying generator can append a sequence number. */
function register(names: Map<string, Operation>, operation: Operation): string {
  const { resource, method } = operation;
  const name = camel(`api-${resource}-${method}`);
  if (names.has(name)) throw new Error(`Ambiguous operation: ${resource}.${method}. Supply an explicit alias.`);
  names.set(name, operation);
  return identifier(name);
}

export { operationName, register };
export type { Aliases, Operation };
