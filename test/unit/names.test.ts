import { expect, it } from 'vitest';
import type { Operation } from '../../src/names.ts';
import { operationName, register } from '../../src/names.ts';

const RESOURCE = { naming: 'resource' } as const;

it.each([
  ['getBooksSummary', 'summary'],
  ['post_books_add_item', 'addItem'],
  ['getBookshelf', 'getBookshelf'],
  ['getBooks', 'getBooks'],
  ['findById', 'findById'],
])('shortens only repeated words in %s', (id, method) => {
  expect.assertions(1);
  expect(operationName(id, ['books'], RESOURCE)).toStrictEqual({ resource: 'books', method });
});

it('preserves the default API and lets aliases win over shortening', () => {
  expect.assertions(2);
  const aliases = { getBooksSummary: { resource: 'library', method: 'lookup' } };
  expect(operationName('getBooksSummary', ['books'], {})).toStrictEqual({ resource: 'books', method: 'getBooksSummary' });
  expect(operationName('getBooksSummary', ['books'], { ...RESOURCE, aliases })).toStrictEqual(aliases.getBooksSummary);
});

it('rejects unsafe or conflicting names after shortening', () => {
  expect.assertions(2);
  const names = new Map<string, Operation>();
  register(names, operationName('getBooksItem', ['books'], RESOURCE));
  expect(() => register(names, operationName('postBooksItem', ['books'], RESOURCE))).toThrow('Ambiguous operation');
  expect(() => operationName('getBooksThen', ['books'], RESOURCE)).toThrow('Invalid API name');
});
