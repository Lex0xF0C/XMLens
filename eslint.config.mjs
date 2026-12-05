import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.spike-dist/**',
      '**/.spike-dist/**',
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
    // Spike S2 runs engines inside browser Workers.
    files: ['spikes/xslt-s2/**/*.mjs'],
    languageOptions: {
      globals: {
        Response: 'readonly',
        URLSearchParams: 'readonly',
        WebAssembly: 'readonly',
        Worker: 'readonly',
        location: 'readonly',
        self: 'readonly',
      },
    },
  },
  {
    files: [
      'packages/core/**/*.ts',
      'packages/project/**/*.ts',
      'packages/viz/**/*.ts',
      'spikes/large-doc/**/*.ts',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'document',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'navigator',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'localStorage',
          message:
            'packages/core, packages/project, and packages/viz must remain browser-storage-free.',
        },
        {
          name: 'sessionStorage',
          message:
            'packages/core, packages/project, and packages/viz must remain browser-storage-free.',
        },
        {
          name: 'indexedDB',
          message:
            'packages/core, packages/project, and packages/viz must remain browser-storage-free.',
        },
        {
          name: 'caches',
          message:
            'packages/core, packages/project, and packages/viz must remain browser-storage-free.',
        },
        {
          name: 'URL',
          message:
            'packages/core, packages/project, and packages/viz must not use DOM/WHATWG URL globals; use the pure RFC 3986 parser.',
        },
        {
          name: 'URLSearchParams',
          message:
            'packages/core, packages/project, and packages/viz must not use DOM/WHATWG URLSearchParams globals.',
        },
        {
          name: 'DOMParser',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'XMLSerializer',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'HTMLElement',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'Element',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'Node',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'NodeList',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'CustomEvent',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'Event',
          message: 'packages/core, packages/project, and packages/viz must remain DOM-free.',
        },
        {
          name: 'location',
          message: 'packages/core, packages/project, and packages/viz must remain browser-free.',
        },
        {
          name: 'history',
          message: 'packages/core, packages/project, and packages/viz must remain browser-free.',
        },
        {
          name: 'fetch',
          message:
            'packages/core, packages/project, and packages/viz must not perform network I/O directly.',
        },
        {
          name: 'XMLHttpRequest',
          message:
            'packages/core, packages/project, and packages/viz must not perform network I/O directly.',
        },
        {
          name: 'alert',
          message: 'packages/core, packages/project, and packages/viz must remain UI-free.',
        },
        {
          name: 'confirm',
          message: 'packages/core, packages/project, and packages/viz must remain UI-free.',
        },
        {
          name: 'prompt',
          message: 'packages/core, packages/project, and packages/viz must remain UI-free.',
        },
      ],
    },
  },
);
