// pdfkit loads these packages, which are published only as ES modules.
const esModules = [
  'fontkit',
  'brotli',
  'dfa',
  'restructure',
  'unicode-properties',
  'unicode-trie',
  'linebreak',
  'png-js',
  '@noble/ciphers',
];

/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/helpers/env.ts'],
  globalSetup: '<rootDir>/tests/helpers/globalSetup.ts',
  globalTeardown: '<rootDir>/tests/helpers/globalTeardown.ts',
  transform: {
    '^.+\\.[jt]s$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }],
  },
  transformIgnorePatterns: [`/node_modules/(?!(${esModules.join('|')})/)`],
  restoreMocks: true,
  maxWorkers: '50%',
  testTimeout: 20_000,
};
