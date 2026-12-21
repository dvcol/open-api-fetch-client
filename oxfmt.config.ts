import { defineOxfmtConfig } from '@dvcol/lint-config/oxfmt';

// Preserve the two snapshots exactly as the TypeScript compiler emits them.
// Let pnpm manage the lockfile and leave linked tools and compiled files untouched.
export default defineOxfmtConfig({ ignorePatterns: ['pnpm-lock.yaml', '.local/**', 'dist/**', 'fixtures/library.d.ts', 'fixtures/records.d.ts'] });
