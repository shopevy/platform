import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { ttfAsData, wasmAsModule } from './vitest.fonts'

// Local values from apps/api/.env.local (#272); what the shell or CI already set wins.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

// Integration tests run against a real local Postgres (docs/api/README.md §7), each run in a
// database of its own. They are a separate project from the unit tests so `pnpm test` stays
// fast and needs nothing running, while `pnpm test:integration` needs the database up.
export default defineConfig({
  plugins: [ttfAsData(), wasmAsModule()],
  // Node loads Pothos and Yoga with the production build of graphql; without this, Vite gives
  // our own imports the development one, and graphql refuses types from a second copy.
  ssr: { resolve: { conditions: ['module', 'node'] } },
  // The Workers runtime's own module, which Node lacks: the entrypoint base classes for tests that import the Worker.
  resolve: { alias: { 'cloudflare:workers': fileURLToPath(new URL('./tests/support/cloudflareWorkers.ts', import.meta.url)) } },
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['./scripts/migrate/vitest-global-setup.ts'],
    // One database per run, shared by the files in it; creating one per file would multiply
    // the migration cost for no isolation the transaction boundary does not already give.
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
