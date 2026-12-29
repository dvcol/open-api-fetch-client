import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { generateClient } from '@dvcol/open-api-fetch-client/generate';

const aliases = { listHistory: { resource: 'history', method: 'list' } };
const contracts = 'test/contracts';
const output = 'fixtures/generated';

await mkdir(output, { recursive: true });
const library = await readFile(`${contracts}/library.json`, 'utf8');
await writeFile(`${output}/moved.json`, library.replace('/history/', '/new/history/'));

await generateClient({ input: `${contracts}/library.json`, output: `${output}/library.ts`, aliases });
await generateClient({ input: `${contracts}/records.json`, output: `${output}/records.ts`, aliases });
await generateClient({ input: `${output}/moved.json`, output: `${output}/moved.ts`, aliases });
await generateClient({ input: `${contracts}/values.json`, output: `${output}/values.ts`, nullQuery: 'empty' });
await generateClient({ input: `${contracts}/values.json`, output: `${output}/literal.ts` });
