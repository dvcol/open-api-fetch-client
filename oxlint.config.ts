import { defineOxlintConfig } from '@dvcol/lint-config/oxlint';

export default defineOxlintConfig({
  // TypeScript emits these two snapshots verbatim. Compare them in the packed tests and check their types in the fixture project.
  // Linked tools and compiled output are validated in their source packages.
  ignorePatterns: ['.local/**', 'dist/**', 'fixtures/library.d.ts', 'fixtures/records.d.ts'],
  overrides: [
    // Unit tests exercise source without requiring a build or a circular package import.
    { files: ['test/**/*.ts'], rules: { 'import/no-relative-parent-imports': 'off' } },
  ],
});
