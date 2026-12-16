import type { RecordedAnswer } from './catalogue'
import { mediaFile, mediaFolder, photoSizeFile, photoUnsizedFile } from './layout'

// The catalogue's pictures on the asset host (LIVE-SHOP §2, §4 step 3): a live build names each one's public copy, so
// no Worker or database serves them.

const assetId = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const shopPicture = new RegExp(`^/shop-api/assets/(${assetId})$`)
const namedPicture = new RegExp(`(?:^/shop-api/assets|/media)/(${assetId})$`)
const maxKeysPerDelete = 1000
// The catalogue's own picture types (core/media.ts `sniffMedia`); an SVG is never served from the public host.
const pictureTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
// Nothing purges the asset host, so a deleted copy (DATA-MODEL §7.11) stops being served once this passes.
const cacheControl = 'public, max-age=3600'
const copiesAtOnce = 8
// Each new copy is a lookup, a read and a write within one Workflow step's limits; the rest keep their Shop API
// address until a later publish copies them.
export const maxCopiesPerStep = 200
/** The sizes stored of each copy, as storefront-core's `storedWidths` asks for them. */
export const photoWidths = [320, 640, 1280] as const
// About half a second's CPU each at worst, within a step's 30 seconds.
export const photosPerStep = 10

export interface PictureCopies {
  /** The media library (`ASSETS`), which holds each picture's file. */
  library: { get: (key: string) => Promise<{ body: ReadableStream } | null> }
  /** `storefront-assets`, behind the asset host. */
  published: {
    list: (options: { prefix: string; cursor?: string }) => Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>
    put: (key: string, value: ReadableStream, options: { httpMetadata: { contentType: string; cacheControl: string } }) => Promise<unknown>
  }
  /** The asset host, `https://sf-assets.<SHOP_DOMAIN>`. */
  origin: string
}

/** A store's file a shopper may see, or null: the Shop API's own lookup, so a hidden product's picture is never copied. */
type ShopFile =(assetId: string) => Promise<{ r2_key: string; mime: string } | null>

const isPicture = (value: unknown): value is { url: string } => typeof value === 'object' && value !== null && typeof (value as { url?: unknown }).url === 'string'

/** Each picture (`image { url }`) in `value`. */
function* picturesIn(value: unknown): Generator<{ url: string }> {
  if (typeof value !== 'object' || value === null) return
  for (const [key, v] of Object.entries(value)) {
    if (key === 'image' && isPicture(v)) yield v
    else yield* picturesIn(v)
  }
}

/** `value` with each picture at the address `swap` gives it. */
const withPictures = (value: unknown, swap: (url: string) => string): unknown => {
  if (Array.isArray(value)) return value.map((v) => withPictures(v, swap))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'image' && isPicture(v) ? { ...v, url: swap(v.url) } : withPictures(v, swap)]))
}

const idsIn = (answers: readonly RecordedAnswer[], pattern: RegExp): Set<string> => {
  const ids = new Set<string>()
  for (const answer of answers) {
    for (const { url } of picturesIn(answer.data)) {
      const id = pattern.exec(url)?.[1]
      if (id) ids.add(id)
    }
  }
  return ids
}

/** The asset ids of the pictures `answers` name, at the Shop API's address or as a copy. */
export const pictureIds = (answers: readonly RecordedAnswer[]): Set<string> => idsIn(answers, namedPicture)

type Listed = Pick<PictureCopies['published'], 'list'>

/** Every key in the store's media folder: one listing, rather than a request per picture. */
const mediaKeys = async (bucket: Listed, storeId: string): Promise<Set<string>> => {
  const keys = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: mediaFolder(storeId), ...(cursor ? { cursor } : {}) })
    for (const object of page.objects) keys.add(object.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return keys
}

/** The asset ids already copied for the store. */
export const copiedIds = async (bucket: Listed, storeId: string): Promise<Set<string>> =>
  new Set([...(await mediaKeys(bucket, storeId))].map((key) => key.slice(mediaFolder(storeId).length)).filter((name) => !name.includes('/')))

/** The asset ids with any file kept, so a size stored as its copy was deleted is found and deleted too. */
export const keptIds = async (bucket: Listed, storeId: string): Promise<Set<string>> =>
  new Set([...(await mediaKeys(bucket, storeId))].map((key) => key.slice(mediaFolder(storeId).length).split('/')[0] ?? ''))

/** The snapshot's store with its logo and favicon at the copies the `Brand` answer names, when those copy the same files. */
export const withBrandCopies = (store: Record<string, unknown>, answers: readonly RecordedAnswer[]): Record<string, unknown> => {
  const brand = answers.find((a) => a.operation === 'Brand')?.data
  if (!brand) return store
  const copied = (field: 'logo' | 'favicon') => {
    const current = store[field]
    const copy = (brand[field] as { image?: unknown } | null | undefined)?.image
    if (!isPicture(current) || !isPicture(copy)) return current
    const id = shopPicture.exec(current.url)?.[1]
    return id && copy.url !== current.url && namedPicture.exec(copy.url)?.[1] === id ? { url: copy.url } : current
  }
  return { ...store, logo: copied('logo'), favicon: copied('favicon') }
}

/** Deletes the store's copies of these files with their stored sizes, in R2's batches of at most 1,000 keys. */
export const deleteCopies = async (bucket: { delete: (keys: string[]) => Promise<unknown> }, storeId: string, ids: readonly string[]): Promise<void> => {
  const keys = ids.flatMap((id) => [mediaFile(storeId, id), ...photoWidths.map((width) => photoSizeFile(storeId, id, width)), photoUnsizedFile(storeId, id)])
  for (let i = 0; i < keys.length; i += maxKeysPerDelete) await bucket.delete(keys.slice(i, i + maxKeysPerDelete))
}

export interface PhotoSizes {
  /** `storefront-assets`, whose copies are already only of files shoppers may see. */
  published: Listed & {
    get: (key: string) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> } | null>
    put: (key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string; cacheControl: string } }) => Promise<unknown>
  }
  /** A photo as a JPEG at each width, or null for one that keeps its original. */
  resize: (bytes: ArrayBuffer, widths: readonly number[]) => Promise<ArrayBuffer[] | null>
}

/** Stores the sizes of the next copies without them, one at a time for memory's sake, and says how many still wait. */
export const storePhotoSizes = async ({ published, resize }: PhotoSizes, storeId: string): Promise<number> => {
  const keys = await mediaKeys(published, storeId)
  const ids = [...keys].map((key) => key.slice(mediaFolder(storeId).length)).filter((name) => !name.includes('/'))
  const waiting = ids.filter((id) => !keys.has(photoUnsizedFile(storeId, id)) && photoWidths.some((width) => !keys.has(photoSizeFile(storeId, id, width))))
  const put = (key: string, value: ArrayBuffer, contentType: string) => published.put(key, value, { httpMetadata: { contentType, cacheControl } })
  for (const id of waiting.slice(0, photosPerStep)) {
    const copy = await published.get(mediaFile(storeId, id))
    if (!copy) continue
    const sizes = await resize(await copy.arrayBuffer(), photoWidths)
    if (!sizes) await put(photoUnsizedFile(storeId, id), new ArrayBuffer(0), 'application/octet-stream')
    for (const [n, size] of (sizes ?? []).entries()) await put(photoSizeFile(storeId, id, photoWidths[n] ?? 0), size, 'image/jpeg')
  }
  return Math.max(0, waiting.length - photosPerStep)
}

/** Copies the answers' pictures not yet on the asset host, at most `maxCopiesPerStep`, then names every copy in their place. */
export const publishPictures = async (copies: PictureCopies, storeId: string, answers: RecordedAnswer[], fileOf: ShopFile): Promise<RecordedAnswer[]> => {
  const named = idsIn(answers, shopPicture)
  if (named.size === 0) return answers
  const published = await copiedIds(copies.published, storeId)
  const missing = [...named].filter((id) => !published.has(id)).slice(0, maxCopiesPerStep)
  for (let i = 0; i < missing.length; i += copiesAtOnce) {
    await Promise.all(
      missing.slice(i, i + copiesAtOnce).map(async (id) => {
        const file = await fileOf(id)
        const object = file && pictureTypes.has(file.mime) ? await copies.library.get(file.r2_key) : null
        if (!file || !object) return
        // Streamed: a picture may be 20 MB (core/media.ts `maxImageBytes`), several at a time.
        await copies.published.put(mediaFile(storeId, id), object.body, { httpMetadata: { contentType: file.mime, cacheControl } })
        published.add(id)
      }),
    )
  }
  // A picture that wasn't copied keeps its Shop API address, which still answers it.
  const swap = (url: string) => {
    const id = shopPicture.exec(url)?.[1]
    return id && published.has(id) ? `${copies.origin}/${mediaFile(storeId, id)}` : url
  }
  return answers.map((answer) => ({ ...answer, data: withPictures(answer.data, swap) as Record<string, unknown> }))
}
