import { copyFile, cp, mkdir, mkdtempDisposable, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';

import { execa as run } from 'execa';
import { describe, expect, it } from 'vitest';

import manifest from '../../package.json' with { type: 'json' };
import config from '../../tsconfig.json' with { type: 'json' };

const ARCHIVE = path.resolve('open-api-fetch-client.tgz');
const TOOLS = {
  producer: ['orval', 'typescript', '@types/node'],
  server: ['typescript', '@types/node'],
  browser: ['typescript', 'vite', '@tanstack/query-core'],
} as const;
const TIMEOUT = 120_000;

/** Only install the tools each isolated consumer needs, with the same versions as CI. */
function projectManifest(profile: keyof typeof TOOLS): string {
  const versions: Record<string, string> = {};
  for (const name of TOOLS[profile]) versions[name] = manifest.devDependencies[name];
  const dependencies = { [manifest.name]: `file:${ARCHIVE}`, ...versions };
  return JSON.stringify({ private: true, type: 'module', packageManager: manifest.packageManager, dependencies });
}

/** Use a clean install in each project so runtime fixtures cannot inherit the generator. */
async function install(root: string, profile: keyof typeof TOOLS): Promise<string> {
  const cwd = path.join(root, profile);
  await mkdir(cwd);
  await writeFile(path.join(cwd, 'package.json'), projectManifest(profile));
  await writeFile(path.join(cwd, 'pnpm-workspace.yaml'), 'autoInstallPeers: false\nregistry: https://registry.npmjs.org/\n');
  const compilerOptions = { ...config.compilerOptions, types: profile === 'browser' ? [] : ['node'] };
  await writeFile(path.join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['*.ts'] }));
  await run('pnpm', ['install', '--ignore-scripts'], { cwd });
  return cwd;
}

/** Give each runtime its own fresh output so the two builds can be compared byte for byte. */
async function generateFor(cwd: string, profile: 'server' | 'browser'): Promise<void> {
  await run(process.execPath, ['generate.ts'], { cwd });
  await cp(path.join(cwd, 'fixtures/generated'), path.resolve(cwd, '..', profile, 'generated'), { recursive: true });
}

/** Generate both clients and exercise contract changes inside the only project that installs Orval. */
async function generate(root: string): Promise<void> {
  const cwd = await install(root, 'producer');
  await cp('test/contracts', path.join(cwd, 'test/contracts'), { recursive: true });
  await copyFile('fixtures/generate.ts', path.join(cwd, 'generate.ts'));
  await copyFile('fixtures/verify.ts', path.join(cwd, 'verify.ts'));
  await run('pnpm', ['exec', 'tsc', '--noEmit'], { cwd });
  await generateFor(cwd, 'server');
  await generateFor(cwd, 'browser');
  await run(process.execPath, ['verify.ts'], { cwd });
}

/** Check each consumer using the types and runtime installed from the tarball. */
async function verify(cwd: string, profile: 'server' | 'browser'): Promise<void> {
  await copyFile(`fixtures/${profile}.ts`, path.join(cwd, 'main.ts'));
  await run('pnpm', ['exec', 'tsc', '--declaration', '--emitDeclarationOnly', '--outDir', 'types'], { cwd });
  await run(process.execPath, ['main.ts'], { cwd });
}

/** Check emitted declarations as well as the runtime and generator entry points. */
async function declarations(cwd: string): Promise<string> {
  const folders = ['types/generated', 'node_modules/@dvcol/open-api-fetch-client/dist'];
  const contents = await Promise.all(
    folders.map(async (directory): Promise<string[]> => {
      const folder = path.join(cwd, directory);
      const files = await readdir(folder);
      const types = files.filter((file) => file.endsWith('.d.ts'));
      return Promise.all(types.map(async (file): Promise<string> => readFile(path.join(folder, file), 'utf8')));
    }),
  );
  return contents.flat().join('\n');
}

/** Exercise the real browser toolchain after strict compilation and native execution. */
async function consumers(root: string): Promise<{ server: string; browser: string }> {
  const server = await install(root, 'server');
  const browser = await install(root, 'browser');
  await generate(root);
  await verify(server, 'server');
  await verify(browser, 'browser');
  await writeFile(path.join(browser, 'index.html'), '<script type="module" src="/main.ts"></script>');
  await run('pnpm', ['exec', 'vite', 'build'], { cwd: browser });
  return { server, browser };
}

describe('packed clients', () => {
  it('packs the checked-out package name and version', async () => {
    expect.assertions(1);
    const { stdout } = await run('tar', ['-xOf', ARCHIVE, 'package/package.json']);
    const packed: unknown = JSON.parse(stdout);
    expect(packed).toMatchObject({ name: manifest.name, version: manifest.version });
  });

  if (env.RELEASE_REF !== undefined) {
    it('matches the exact stable release tag', () => {
      expect.assertions(2);
      expect(manifest.version).toMatch(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u);
      expect(env.RELEASE_REF).toBe(`refs/tags/v${manifest.version}`);
    });
  }

  it(
    'keeps the generated API stable across routes and independent of generator and UI dependencies',
    async () => {
      expect.assertions(6);
      await using sandbox = await mkdtempDisposable(path.join(tmpdir(), 'fetch-client-'));
      const { server, browser } = await consumers(sandbox.path);
      const library = await readFile(path.join(server, 'types/generated/library.d.ts'), 'utf8');
      expect(await readFile(path.join(server, 'types/generated/moved.d.ts'), 'utf8')).toBe(library);
      expect(await readFile(path.join(browser, 'types/generated/library.d.ts'), 'utf8')).toBe(library);
      expect(await declarations(server)).not.toMatch(/orval|\/generate|\/dist\//iu);
      expect(await declarations(browser)).not.toMatch(/orval|\/generate|\/dist\//iu);
      expect(await readFile(path.join(server, 'generated/library.ts'), 'utf8')).toBe(
        await readFile(path.join(browser, 'generated/library.ts'), 'utf8'),
      );
      expect(await readFile(path.join(server, 'generated/records.ts'), 'utf8')).toBe(
        await readFile(path.join(browser, 'generated/records.ts'), 'utf8'),
      );
    },
    TIMEOUT,
  );
});
