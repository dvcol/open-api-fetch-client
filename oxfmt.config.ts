import { defineOxfmtConfig } from '@dvcol/lint-config/oxfmt';

// Orval owns the generated fixture clients. Formatting them would hide generator differences.
// Let pnpm manage the lockfile and leave linked tools and compiled files untouched.
export default defineOxfmtConfig({ ignorePatterns: ['pnpm-lock.yaml', '.local/**', 'dist/**', 'fixtures/generated/**'] });
