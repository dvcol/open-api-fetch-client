import { defineOxfmtConfig } from '@dvcol/lint-config/oxfmt';

// Let pnpm manage the lockfile and leave linked tools and compiled files untouched.
export default defineOxfmtConfig({ ignorePatterns: ['pnpm-lock.yaml', '.local/**', 'dist/**'] });
