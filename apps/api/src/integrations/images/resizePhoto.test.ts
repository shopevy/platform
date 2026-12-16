import { describe, expect, it } from 'vitest'
import { sniffMedia } from '#core/media'
import { resizePhoto } from './resizePhoto'

// Card #2041: a catalogue picture's stored sizes (storefront LIVE-SHOP §4 step 12).

const widths = [320, 640, 1280]
const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
// One grey, 400 × 40.
const jpeg = bytesOf('/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEABAQEBAREBIUFBIZGxgbGSUiHx8iJTgoKygrKDhVNT41NT41VUtbSkVKW0uHal5eaoecg3yDnL2pqb3u4u7///8BEBAQEBEQEhQUEhkbGBsZJSIfHyIlOCgrKCsoOFU1PjU1PjVVS1tKRUpbS4dqXl5qh5yDfIOcvampve7i7v/////AABEIACgBkAMBIgACEQEDEQH/xABLAAEBAAAAAAAAAAAAAAAAAAAABhABAAAAAAAAAAAAAAAAAAAAAAEBAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8ApAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAf/9k=')
const webp = bytesOf('UklGRlgAAABXRUJQVlA4IEwAAAAQBwCdASqQASgAPtFosFMoJiSioGgBABoJaW7hdUAAO6HVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbJiHVUfgAD+/q5AAAAAAAAA')
const bufferOf = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer
/** The JPEG with its frame's marker, height and width changed: FF C0, length 17, precision 8. */
const framed = (marker: number, width: number, height: number) => {
  const out = jpeg.slice()
  const at = out.findIndex((b, i) => b === 0xff && out[i + 1] === 0xc0)
  out.set([0xff, marker, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255], at)
  return out
}
const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0]
/** A PNG's chunks up to its first IDAT; colour type 3 is a palette. */
const png = (colour: number, ...between: number[][]) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [0, 0, 2, 0x80, 0, 0, 1, 0xe0, 8, colour, 0, 0, 0]), ...between.flat(), ...chunk('IDAT', [0])])

describe('resizePhoto', () => {
  it.each([
    ['JPEG', jpeg],
    ['WebP', webp],
  ])('makes a %s photo a JPEG at each width, never larger than it is', async (_, photo) => {
    const sizes = await resizePhoto(bufferOf(photo), widths)
    expect(sizes?.map((s) => sniffMedia(new Uint8Array(s)))).toEqual([
      { kind: 'image', ext: 'jpg', mime: 'image/jpeg', width: 320, height: 32 },
      { kind: 'image', ext: 'jpg', mime: 'image/jpeg', width: 400, height: 40 },
      { kind: 'image', ext: 'jpg', mime: 'image/jpeg', width: 400, height: 40 },
    ])
  })

  it('keeps the original of a photo with clear parts, which a JPEG would fill in', async () => {
    expect(await resizePhoto(bufferOf(png(6)), widths)).toBeNull()
    expect(await resizePhoto(bufferOf(png(3, chunk('PLTE', [0, 0, 0]), chunk('tRNS', [0]))), widths)).toBeNull()
  })

  it('keeps the original of a photo too large to decode beside live requests', async () => {
    expect(await resizePhoto(bufferOf(framed(0xc0, 9000, 6000)), widths)).toBeNull()
    expect(await resizePhoto(bufferOf(framed(0xc2, 3000, 4000)), widths)).toBeNull()
  })

  it('keeps the original of a file it can’t read', async () => {
    expect(await resizePhoto(new TextEncoder().encode('not a picture').buffer as ArrayBuffer, widths)).toBeNull()
    expect(await resizePhoto(bufferOf(jpeg.slice(0, 60)), widths)).toBeNull()
  })
})
