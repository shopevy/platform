import { isProgressiveJpeg, sniffMedia } from '#core/media'

// A photo's smaller copies, made in the Worker so no monthly resizing limit applies (storefront LIVE-SHOP §4 step 12).

// Measured on #2041 against the isolate's 128 MB: the decoder streams a photo in about 2 MB, but holds a WebP or a
// progressive JPEG whole, 41 MB at 6 megapixels.
const maxStreamedPixels = 50_000_000
const maxWholePixels = 6_000_000
const quality = 82

/** A PNG whose palette or colour key makes pixels clear, which its header doesn't say; chunks before the first IDAT. */
const hasClearColour = (bytes: Uint8Array): boolean => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 8; i + 8 <= bytes.byteLength; i += 12 + view.getUint32(i)) {
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    if (type === 'tRNS') return true
    if (type === 'IDAT') return false
  }
  return false
}

const loadSip = async () => {
  const sip = await import('@standardagents/sip')
  await sip.ready()
  return sip
}

/** sip finds its WebP decoder on disk, which a Worker lacks, so the Worker hands the decoder over first. */
const loadWebp = async () => {
  const [{ init }, wasm] = await Promise.all([import('@jsquash/webp/decode.js'), import('@jsquash/webp/codec/dec/webp_dec.wasm')])
  // Workers have no ImageData, which the decoder answers with.
  ;(globalThis as { ImageData?: unknown }).ImageData ??= class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  }
  // Its types leave out the compiled module its README passes.
  await (init as unknown as (module: WebAssembly.Module) => Promise<unknown>)(wasm.default)
}

/**
 * `bytes` as a JPEG at each of `widths`, never enlarged and turned as its camera says; null for a photo that keeps its
 * original: one with transparency, too large to decode here, or unreadable.
 */
export const resizePhoto = async (bytes: ArrayBuffer, widths: readonly number[]): Promise<ArrayBuffer[] | null> => {
  const view = new Uint8Array(bytes)
  const type = sniffMedia(view)
  if (type?.kind !== 'image' || !type.width || !type.height) return null
  const whole = type.ext === 'webp' || (type.ext === 'jpg' && isProgressiveJpeg(view))
  if (type.width * type.height > (whole ? maxWholePixels : maxStreamedPixels)) return null
  if (type.ext === 'png' && hasClearColour(view)) return null
  const sip = await loadSip()
  if (type.ext === 'webp') await loadWebp()
  try {
    if ((await sip.inspect(bytes)).info.hasAlpha) return null
    const sizes: ArrayBuffer[] = []
    for (const width of widths) sizes.push((await sip.collect(sip.transform(bytes, { width, quality }))).data)
    return sizes
  } catch {
    return null
  }
}
