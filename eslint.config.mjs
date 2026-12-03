import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.spike-dist/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.test.mjs', 'spikes/**/*.mjs'],
    languageOptions: {
      globals: {
        Buffer: 'readonly',
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
        URL: 'readonly',
        clearTimeout: 'readonly',
        console: 'readonly',
        performance: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    files: ['packages/core/**/*.ts', 'packages/viz/**/*.ts', 'spikes/large-doc/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'document', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'navigator', message: 'packages/core and packages/viz must remain DOM-free.' },
        {
          name: 'localStorage',
          message: 'packages/core and packages/viz must remain browser-storage-free.',
        },
        {
          name: 'sessionStorage',
          message: 'packages/core and packages/viz must remain browser-storage-free.',
        },
        { name: 'DOMParser', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'XMLSerializer', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'HTMLElement', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'Element', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'Node', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'NodeList', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'CustomEvent', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'Event', message: 'packages/core and packages/viz must remain DOM-free.' },
        { name: 'location', message: 'packages/core and packages/viz must remain browser-free.' },
        { name: 'history', message: 'packages/core and packages/viz must remain browser-free.' },
        {
          name: 'fetch',
          message: 'packages/core and packages/viz must not perform network I/O directly.',
        },
        {
          name: 'XMLHttpRequest',
          message: 'packages/core and packages/viz must not perform network I/O directly.',
        },
        { name: 'alert', message: 'packages/core and packages/viz must remain UI-free.' },
        { name: 'confirm', message: 'packages/core and packages/viz must remain UI-free.' },
        { name: 'prompt', message: 'packages/core and packages/viz must remain UI-free.' },
      ],
    },
  },
);
