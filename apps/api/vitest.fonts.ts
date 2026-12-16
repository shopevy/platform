import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

/** A `.ttf` import as the ArrayBuffer wrangler's `Data` rule gives the Worker (wrangler.jsonc `rules`). */
export const ttfAsData = (): Plugin => ({
  name: 'ttf-as-data',
  enforce: 'pre',
  load(id) {
    if (!id.endsWith('.ttf')) return null
    const base64 = readFileSync(id).toString('base64')
    return `const b = Buffer.from(${JSON.stringify(base64)}, 'base64'); export default b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)`
  },
})

const require = createRequire(import.meta.url)
const compiled = '\0virtual:wasm:'

/** A `.wasm` import as the compiled module wrangler gives the Worker; its id is the path in hex, or Vitest would hand the package's file to Node. */
export const wasmAsModule = (): Plugin => ({
  name: 'wasm-as-module',
  enforce: 'pre',
  resolveId: (source) => (source.endsWith('.wasm') ? `${compiled}${Buffer.from(require.resolve(source)).toString('hex')}` : null),
  load: (id) => (id.startsWith(compiled) ? `import { readFileSync } from 'node:fs'; export default new WebAssembly.Module(readFileSync(${JSON.stringify(Buffer.from(id.slice(compiled.length), 'hex').toString())}))` : null),
})
