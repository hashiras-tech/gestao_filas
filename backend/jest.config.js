/**
 * Dois projetos:
 *  - unit: domínio e casos de uso com portas falsas (sem banco), *.spec.ts
 *  - integration: casos de uso + adaptadores Drizzle contra Postgres real, *.int-spec.ts
 *    Cada execução cria um banco descartável a partir de um template com as migrations (test/setup).
 */
const swc = {
  swcrc: false,
  sourceMaps: 'inline',
  jsc: {
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
    target: 'es2022',
    keepClassNames: true,
  },
  module: { type: 'commonjs' },
};
const transform = { '^.+\\.ts$': ['@swc/jest', swc] };
module.exports = {
  projects: [
    { displayName: 'unit', testEnvironment: 'node', transform, rootDir: '.', testMatch: ['<rootDir>/src/**/*.spec.ts'] },
    {
      displayName: 'integration',
      testEnvironment: 'node',
      transform,
      rootDir: '.',
      testMatch: ['<rootDir>/src/**/*.int-spec.ts', '<rootDir>/test/**/*.e2e-spec.ts'],
      globalSetup: '<rootDir>/test/setup/global-setup.ts',
      globalTeardown: '<rootDir>/test/setup/global-teardown.ts',
      setupFiles: ['<rootDir>/test/setup/env.ts'],
    },
  ],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/**/*.int-spec.ts', '!src/main.ts', '!src/**/schema/**'],
  coverageDirectory: 'coverage',
  testTimeout: 30000,
};
