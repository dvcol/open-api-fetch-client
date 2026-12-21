import assert from 'node:assert/strict';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { generateClient } from '@dvcol/open-api-fetch-client/generate';

for (const project of ['server', 'browser']) {
  const runtime = createRequire(new URL(`../${project}/main.ts`, import.meta.url));
  for (const name of ['orval', 'react']) assert.throws(() => runtime.resolve(name), { code: 'MODULE_NOT_FOUND' });
}

const aliases = { listHistory: { resource: 'history', method: 'list' } };
async function verifyGeneration(name: string): Promise<void> {
  const options = { input: `${name}.json`, output: `../browser/${name}.ts`, aliases };
  await generateClient(options);
  const original = await readFile(options.output, 'utf8');
  await generateClient(options);
  assert.equal(await readFile(options.output, 'utf8'), original);
  assert.doesNotMatch(original, /orval/iu);
}
await verifyGeneration('library');
await verifyGeneration('records');
await copyFile('../browser/library.ts', '../server/library.ts');
const input = await readFile('library.json', 'utf8');
await writeFile('moved.json', input.replace('/history/', '/new/history/'));
await generateClient({ input: 'moved.json', output: '../server/moved.ts', aliases });
const output = '../server/library.ts';
const before = await readFile(output, 'utf8');
const duplicates = { ...aliases, addNote: aliases.listHistory };
await assert.rejects(generateClient({ input: 'library.json', output, aliases: duplicates }), /Ambiguous operation/u);
await assert.rejects(
  generateClient({ input: 'library.json', output, aliases: { addNote: { resource: 'notes', method: 'then' } } }),
  /Invalid API name/u,
);
const missingId: unknown = JSON.parse(input, (key: string, value: unknown): unknown =>
  key === 'operationId' && value === 'addNote' ? undefined : value,
);
await writeFile('invalid.json', JSON.stringify(missingId));
await assert.rejects(generateClient({ input: 'invalid.json', output }), /operationId/u);
assert.equal(await readFile(output, 'utf8'), before);
