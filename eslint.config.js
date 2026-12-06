import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', 'dist-crazygames/**', '.vercel-deploy/**', '**/node_modules/**', 'apps/game/public/**', 'assets/**', 'data/**', 'test-results/**', 'playwright-report/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-this-alias': 'off',
      'no-console': 'off',
    },
  },
  {
    // The deterministic simulation package must stay free of rendering / DOM dependencies (Phase 7 server runs it).
    files: ['packages/shared/**/*.ts'],
    languageOptions: { globals: { ...globals.es2021 } },
    rules: {
      'no-restricted-imports': ['error', { patterns: ['three', 'three/*', 'vite', 'vite/*'] }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage', 'performance', 'requestAnimationFrame'],
      'no-restricted-properties': ['error', { object: 'Date', property: 'now', message: 'The sim must be deterministic: no wall-clock time.' }, { object: 'Math', property: 'random', message: 'Use the seeded Rng in packages/shared.' }],
    },
  },
);
