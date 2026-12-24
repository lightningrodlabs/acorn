import { defineConfig } from 'vitest/config'

export default defineConfig({
  // moss-search.test.ts imports the UI's search code, which reads this
  // webpack build constant (web/src/holochainConfig.ts).
  define: { __MAIN_APP_ID__: JSON.stringify('test-main-app-id') },
  test: {
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 60 * 1000 * 3,
    exclude: ['**/node_modules/**'],
  },
})
