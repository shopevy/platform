import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { ttfAsData, wasmAsModule } from './vitest.fonts'

// Local values from apps/api/.env.local (#272); what the shell or CI already set wins.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export default defineConfig({
  plugins: [ttfAsData(), wasmAsModule()],
  // Node loads Pothos and Yoga with the production build of graphql; without this, Vite gives
  // our own imports the development one, and graphql refuses types from a second copy.
  ssr: { resolve: { conditions: ['module', 'node'] } },
  // The Workers runtime's own module, which Node lacks: the entrypoint base classes for tests that import the Worker.
  resolve: { alias: { 'cloudflare:workers': fileURLToPath(new URL('./tests/support/cloudflareWorkers.ts', import.meta.url)) } },
  test: {
    // tests/ is the integration suite, which creates a database of its own per run and has
    // its own config. Excluded here so `pnpm test` does not run it twice.
    exclude: ['node_modules/**', 'dist/**', 'tests/**'],
    // Every DB-backed test file connects to DATABASE_URL directly; this guards the host once
    // for the whole run instead of relying on individual test files to call assertLocalHost.
    globalSetup: ['./scripts/migrate/vitest-global-setup.ts'],
  },
})
