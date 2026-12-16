// A WebAssembly file, compiled by wrangler's default `CompiledWasm` rule (and vitest.fonts.ts in tests): `import()` gives it as `default`.
declare module '*.wasm' {
  const module: WebAssembly.Module
  export = module
}
