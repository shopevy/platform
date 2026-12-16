import { describe, expect, it } from 'vitest'
import type { RecordedAnswer } from './catalogue'
import { copiedIds, deleteCopies, keptIds, maxCopiesPerStep, photosPerStep, pictureIds, publishPictures, storePhotoSizes, withBrandCopies, type PhotoSizes, type PictureCopies } from './media'

// Card #1105: a live build's pictures are copied to the asset host and named there (LIVE-SHOP §2, §4 step 3).

const store = '11111111-1111-4111-8111-111111111111'
const shirt = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const mug = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const logo = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const origin = 'https://sf-assets.my-store.one'
const copyOf = (id: string) => `${origin}/stores/${store}/media/${id}`
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** The files `answers` name by their copy on the asset host. */
const copiesIn = (answers: readonly RecordedAnswer[]) => new Set([...JSON.stringify(answers).matchAll(/\/media\/([0-9a-f-]{36})/g)].map((m) => m[1]))

const answers = (): RecordedAnswer[] => [
  { operation: 'Product', variables: { slug: 'shirt' }, data: { product: { photos: [{ alt: 'Front', image: { url: `/shop-api/assets/${shirt}` } }], video: { file: { url: `/shop-api/assets/${mug}` } }, related: [{ photo: { image: { url: `/shop-api/assets/${mug}` } } }] } } },
  { operation: 'Collection', variables: { slug: 'summer' }, data: { collection: { image: { url: `/shop-api/assets/${logo}` } } } },
]

/** The media library and the asset host in memory; `listed` counts the asset host's listings. */
const buckets = () => {
  const published = new Map<string, { contentType: string; cacheControl: string }>()
  const counts = { listed: 0 }
  const copies: PictureCopies = {
    library: { get: async (key) => ({ body: new Blob([key]).stream() }) },
    published: {
      list: async ({ prefix }) => (counts.listed++, { objects: [...published.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
      put: async (key, value, { httpMetadata }) => {
        await new Response(value).arrayBuffer()
        published.set(key, httpMetadata)
      },
    },
    origin,
  }
  return { copies, published, counts }
}

// A shirt and a mug are pictures shoppers see; the logo is an SVG, never published from the asset host.
const files: Record<string, { r2_key: string; mime: string }> = {
  [shirt]: { r2_key: 'k/shirt', mime: 'image/webp' },
  [mug]: { r2_key: 'k/mug', mime: 'image/png' },
  [logo]: { r2_key: 'k/logo', mime: 'image/svg+xml' },
}
const fileOf = async (id: string) => files[id] ?? { r2_key: `k/${id}`, mime: 'image/jpeg' }

describe('publishPictures', () => {
  it('copies each picture once with its own type and an hour’s cache, and names the copy in its place', async () => {
    const { copies, published } = buckets()
    const out = await publishPictures(copies, store, answers(), fileOf)
    expect([...published.keys()].sort()).toEqual([`stores/${store}/media/${mug}`, `stores/${store}/media/${shirt}`].sort())
    expect(published.get(`stores/${store}/media/${shirt}`)).toEqual({ contentType: 'image/webp', cacheControl: 'public, max-age=3600' })
    expect(out[0]?.data).toEqual({ product: { photos: [{ alt: 'Front', image: { url: copyOf(shirt) } }], video: { file: { url: `/shop-api/assets/${mug}` } }, related: [{ photo: { image: { url: copyOf(mug) } } }] } })
    // An SVG keeps the Shop API's address, which serves it with its own CSP.
    expect(out[1]?.data).toEqual({ collection: { image: { url: `/shop-api/assets/${logo}` } } })
  })

  it('lists the asset host once and looks up only the files not copied yet', async () => {
    const { copies, published, counts } = buckets()
    await publishPictures(copies, store, answers(), fileOf)
    const asked: string[] = []
    counts.listed = 0
    const out = await publishPictures(copies, store, answers(), async (id) => (asked.push(id), fileOf(id)))
    expect(counts.listed).toBe(1)
    expect(asked).toEqual([logo])
    expect(published.size).toBe(2)
    expect(copiesIn(out)).toEqual(new Set([shirt, mug]))
  })

  it('leaves a picture shoppers may not see at its Shop API address', async () => {
    const { copies, published } = buckets()
    const out = await publishPictures(copies, store, answers(), async (id) => (id === shirt ? null : fileOf(id)))
    expect(published.size).toBe(1)
    expect(copiesIn(out)).toEqual(new Set([mug]))
    expect(JSON.stringify(out)).toContain(`/shop-api/assets/${shirt}`)
  })

  it('copies at most a step’s share across several batches, and names the rest by the Shop API until a later step', async () => {
    const { copies, published } = buckets()
    const many: RecordedAnswer[] = [{ operation: 'Listing', variables: {}, data: { products: { nodes: Array.from({ length: maxCopiesPerStep + 5 }, (_, n) => ({ photo: { image: { url: `/shop-api/assets/${idOf(n)}` } } })) } } }]
    const first = await publishPictures(copies, store, many, fileOf)
    expect(published.size).toBe(maxCopiesPerStep)
    expect(copiesIn(first).size).toBe(maxCopiesPerStep)
    expect(copiesIn(await publishPictures(copies, store, many, fileOf)).size).toBe(maxCopiesPerStep + 5)
  })

  it('asks nothing when the answers name no picture', async () => {
    const { copies, counts } = buckets()
    const none: RecordedAnswer[] = [{ operation: 'Menu', variables: {}, data: { menu: [] } }]
    expect(await publishPictures(copies, store, none, fileOf)).toBe(none)
    expect(counts.listed).toBe(0)
  })
})

describe('the copies a run keeps track of', () => {
  it('reads a picture’s file from the Shop API’s address and from a copy’s alike', () => {
    const named: RecordedAnswer[] = [{ operation: 'Listing', variables: {}, data: { nodes: [{ photo: { image: { url: `/shop-api/assets/${shirt}` } } }, { photo: { image: { url: copyOf(mug) } } }, { video: { file: { url: `/shop-api/assets/${logo}` } } }] } }]
    expect(pictureIds(named)).toEqual(new Set([shirt, mug]))
  })

  it('lists every page of a store’s copies, and deletes them with their sizes in R2’s batches of 1,000', async () => {
    const keys = Array.from({ length: 2500 }, (_, n) => `stores/${store}/media/${idOf(n)}`)
    const list = async ({ cursor }: { prefix: string; cursor?: string }) => {
      const from = Number(cursor ?? 0)
      return { objects: keys.slice(from, from + 1000).map((key) => ({ key })), truncated: from + 1000 < keys.length, cursor: String(from + 1000) }
    }
    expect((await copiedIds({ list }, store)).size).toBe(2500)
    const batches: string[][] = []
    await deleteCopies({ delete: async (k: string[]) => void batches.push(k) }, store, keys.map((_, n) => idOf(n)))
    expect(batches.map((b) => b.length)).toEqual([...Array.from({ length: 12 }, () => 1000), 500])
    expect(batches[0]?.slice(0, 5)).toEqual(['', '/320.jpg', '/640.jpg', '/1280.jpg', '/none'].map((end) => `stores/${store}/media/${idOf(0)}${end}`))
  })

  it('counts a picture once whatever sizes it has, and one whose copy is gone only as kept', async () => {
    const names = [shirt, `${shirt}/320.jpg`, `${shirt}/640.jpg`, `${mug}/none`]
    const bucket = { list: async () => ({ objects: names.map((name) => ({ key: `stores/${store}/media/${name}` })), truncated: false }) }
    expect(await copiedIds(bucket, store)).toEqual(new Set([shirt]))
    expect(await keptIds(bucket, store)).toEqual(new Set([shirt, mug]))
  })
})

// Card #2041: the sizes live pages load, so no picture needs Cloudflare's resizer.
describe('storePhotoSizes', () => {
  const folder = `stores/${store}/media/`
  /** The store's copies in memory, each `bytes` long; `resize` answers null for a one-byte one. */
  const copied = (bytes: Record<string, number>) => {
    const files = new Map(Object.entries(bytes).map(([id, length]) => [`${folder}${id}`, { bytes: new ArrayBuffer(length), type: 'image/png' }]))
    const resized: number[] = []
    const sizes: PhotoSizes = {
      published: {
        list: async ({ prefix }) => ({ objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
        get: async (key) => {
          const found = files.get(key)
          return found ? { arrayBuffer: async () => found.bytes } : null
        },
        put: async (key, value, { httpMetadata }) => void files.set(key, { bytes: value, type: httpMetadata.contentType }),
      },
      resize: async (photo, widths) => (resized.push(photo.byteLength), photo.byteLength === 1 ? null : widths.map((w) => new ArrayBuffer(w))),
    }
    return { sizes, files, resized }
  }

  it('stores each size of a copy beside it once, and notes a picture that keeps its original', async () => {
    const { sizes, files, resized } = copied({ [shirt]: 2, [mug]: 1 })
    expect(await storePhotoSizes(sizes, store)).toBe(0)
    expect([320, 640, 1280].map((w) => files.get(`${folder}${shirt}/${w}.jpg`))).toEqual([320, 640, 1280].map((w) => ({ bytes: new ArrayBuffer(w), type: 'image/jpeg' })))
    expect([...files.keys()].filter((k) => k.startsWith(`${folder}${mug}`))).toEqual([`${folder}${mug}`, `${folder}${mug}/none`])
    expect(await storePhotoSizes(sizes, store)).toBe(0)
    expect(resized).toEqual([2, 1])
  })

  it('makes a picture’s sizes again when an earlier step stopped part way', async () => {
    const { sizes, files } = copied({ [shirt]: 2 })
    files.set(`${folder}${shirt}/320.jpg`, { bytes: new ArrayBuffer(320), type: 'image/jpeg' })
    await storePhotoSizes(sizes, store)
    expect(files.has(`${folder}${shirt}/1280.jpg`)).toBe(true)
  })

  it('does a step’s share and says how many wait', async () => {
    const { sizes, resized } = copied(Object.fromEntries(Array.from({ length: photosPerStep + 3 }, (_, n) => [idOf(n), 2])))
    expect(await storePhotoSizes(sizes, store)).toBe(3)
    expect(resized).toHaveLength(photosPerStep)
    expect(await storePhotoSizes(sizes, store)).toBe(0)
    expect(resized).toHaveLength(photosPerStep + 3)
  })
})

describe('withBrandCopies', () => {
  const brand = (logoUrl: string | null): RecordedAnswer => ({ operation: 'Brand', variables: {}, data: { logo: { image: logoUrl ? { url: logoUrl } : null }, favicon: { image: { url: `/shop-api/assets/${mug}` } } } })
  const snapshotStore = { name: 'Juniper', logo: { url: `/shop-api/assets/${shirt}` }, favicon: { url: `/shop-api/assets/${mug}` } }

  it('names the copy of the logo the Brand answer recorded, and keeps a favicon that was not copied at the Shop API', () => {
    expect(withBrandCopies(snapshotStore, [brand(copyOf(shirt))])).toEqual({ ...snapshotStore, logo: { url: copyOf(shirt) } })
  })

  it('keeps the store as it is without a Brand answer, or when the copy is of another file (a page run after a new logo)', () => {
    expect(withBrandCopies(snapshotStore, [])).toBe(snapshotStore)
    expect(withBrandCopies(snapshotStore, [brand(copyOf(logo))])).toEqual(snapshotStore)
    expect(withBrandCopies({ ...snapshotStore, logo: null }, [brand(copyOf(shirt))])).toEqual({ ...snapshotStore, logo: null })
  })

  it('counts the brand’s copies among the pictures a build names, so pruning keeps them', () => {
    expect(pictureIds([brand(copyOf(shirt))])).toEqual(new Set([shirt, mug]))
  })
})
