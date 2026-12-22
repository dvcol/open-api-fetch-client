import { mkdtempDisposable, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { execa as run } from 'execa';
import { expect, it } from 'vitest';

const RELEASE_NOTES = '## 1.0.0\n\n### Features\n\n* **client:** generate typed resources\n';

// Exercise the real formatter's file discovery in isolation without editing the project's release history.
it('preserves release notes while enforcing formatting in authored Markdown', async () => {
  expect.assertions(2);
  await using sandbox = await mkdtempDisposable(path.join(tmpdir(), 'fetch-release-'));
  const cwd = sandbox.path;
  await symlink(path.resolve('oxfmt.config.ts'), path.join(cwd, 'oxfmt.config.ts'));
  await writeFile(path.join(cwd, 'CHANGELOG.md'), RELEASE_NOTES);
  await writeFile(path.join(cwd, 'README.md'), RELEASE_NOTES);
  const check = await run('oxfmt', ['--check'], { cwd, reject: false });
  expect(check.stdout).toContain('README.md');
  expect(check.stdout).not.toContain('CHANGELOG.md');
});
