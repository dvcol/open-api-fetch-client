import { defineOxlintConfig } from '@dvcol/lint-config/oxlint';

export default defineOxlintConfig({
  // Type-check Orval output in the fixture project without applying source style rules to generated files.
  // Linked tools and compiled output are validated in their source packages.
  ignorePatterns: ['.local/**', 'dist/**', 'fixtures/generated/**'],
  overrides: [
    // Unit tests exercise source without requiring a build or a circular package import.
    { files: ['test/**/*.ts'], rules: { 'import/no-relative-parent-imports': 'off' } },
  ],
});
