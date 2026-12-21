import { defineOxlintConfig } from '@dvcol/lint-config/oxlint';

export default defineOxlintConfig({
  // Linked tools and compiled output are validated in their source packages.
  ignorePatterns: ['.local/**', 'dist/**'],
  overrides: [
    // Unit tests exercise source without requiring a build or a circular package import.
    { files: ['test/**/*.ts'], rules: { 'import/no-relative-parent-imports': 'off' } },
  ],
});
