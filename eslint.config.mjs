import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import allemni from './packages/eslint-plugin/src/index.js'

export default tseslint.config(
  { ignores: ['research/**', '**/node_modules/**', '**/dist/**', '**/out/**', 'apps/desktop/dist/**', '**/migrations/**', '.agents/**', '.claude/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { rules: { '@typescript-eslint/no-explicit-any': 'error' } },
  {
    files: ['packages/ui/src/**/*.tsx', 'apps/desktop/src/renderer/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    plugins: { 'allemni': allemni },
    rules: {
      'allemni/no-literal-ui-text': 'error',
      'allemni/no-arbitrary-design-values': 'error',
    },
  },
  {
    // The website's one script runs in the browser.
    files: ['site/**/*.js'],
    languageOptions: {
      globals: Object.fromEntries(
        ['window', 'document', 'matchMedia', 'addEventListener', 'scrollY', 'IntersectionObserver', 'getComputedStyle', 'setTimeout', 'setInterval'].map((g) => [g, 'readonly']),
      ),
    },
  },
)
