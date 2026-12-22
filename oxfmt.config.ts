import { defineOxfmtConfig } from '@dvcol/lint-config/oxfmt';

// Orval owns the generated fixture clients. Formatting them would hide generator differences.
// Preserve commit-and-tag-version's changelog bullets so release checks can run on the generated commit.
// Let pnpm manage the lockfile and leave linked tools and compiled files untouched.
export default defineOxfmtConfig({ ignorePatterns: ['CHANGELOG.md', 'pnpm-lock.yaml', '.local/**', 'dist/**', 'fixtures/generated/**'] });
