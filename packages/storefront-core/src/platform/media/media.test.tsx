// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Provided, store } from '../../../test/shop'
import { createShopClient } from '../api/client'
import { StorefrontProvider, type RenderMode } from '../store/context'
import { frameAddress, Image, Picture, SmallPhoto, StoreLogo, Video } from './media'
import { asMain, photoSchema, videoSchema } from './photo'

const photo = photoSchema.parse({ alt: 'Front', image: { url: 'https://shop.example/shop-api/assets/a' } })
const video = videoSchema.parse({ file: { url: 'https://shop.example/shop-api/assets/v' } })

const html = (mode: RenderMode, node: React.ReactNode) => renderToStaticMarkup(<Provided mode={mode}>{node}</Provided>)

describe('frameAddress', () => {
  const base = '/__studio/abcdefghijklmnopqrstuv/'
  it('moves a shop file under the frame’s session path, whatever origin it was written with, and leaves other addresses alone', () => {
    expect(frameAddress('https://test-preview.my-store.localhost/shop-api/assets/a1', base)).toBe(`${base}shop-api/assets/a1`)
    expect(frameAddress('/shop-api/assets/a1', base)).toBe(`${base}shop-api/assets/a1`)
    expect(frameAddress('https://cdn.example/x.png', base)).toBe('https://cdn.example/x.png')
    expect(frameAddress('https://shop.example/shop-api/assets/a1', null)).toBe('https://shop.example/shop-api/assets/a1')
  })
})

describe('Image in the studio frame', () => {
  it('asks for the shop’s files at the host root outside the frame’s session path, since the frame carries no cookie', () => {
    if (!photo) throw new Error('no photo')
    expect(html('studio', <Image image={photo} alt="Front" ratio={1} />)).toContain('src="https://shop.example/shop-api/assets/a"')
  })
})

describe('Image', () => {
  it('is resized in modern formats on the live site, with its width and height always set', () => {
    if (!photo) throw new Error('no photo')
    const live = html('live', <Image image={photo} alt="Front" ratio={0.8} sizes="50vw" />)
    expect(live).toContain('src="/cdn-cgi/image/width=640,quality=82,format=auto,onerror=redirect/https://shop.example/shop-api/assets/a"')
    expect(live).toContain('320w')
    expect(live).toContain('width="1200" height="1500"')
    expect(live).toContain('loading="lazy"')
    expect(html('preview', <Image image={photo} alt="Front" ratio={1} />)).toContain('src="https://shop.example/shop-api/assets/a"')
  })

  it('shows the original under `next dev`, which has no Cloudflare to resize it', () => {
    if (!photo) throw new Error('no photo')
    vi.stubEnv('NODE_ENV', 'development')
    try {
      const dev = html('live', <Image image={photo} alt="Front" ratio={1} />)
      expect(dev).toContain('src="https://shop.example/shop-api/assets/a"')
      expect(dev).not.toContain('cdn-cgi')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("loads eagerly only the picture core chose as the page's main one", () => {
    if (!photo) throw new Error('no photo')
    const main = html('live', <Image image={asMain(photo)} alt="Front" ratio={1} />)
    expect(main).toContain('loading="eager"')
    expect(main).toMatch(/fetchpriority="high"/i)
  })

  it('takes no picture without an address', () => {
    expect(photoSchema.parse({ alt: 'x', image: null })).toBeNull()
  })
})

describe('Video', () => {
  it('needs a poster, never preloads, and always offers its controls, playing on its own or not', () => {
    if (!photo || !video) throw new Error('no media')
    const out = html('preview', <Video video={video} poster={photo} label="How it drapes" ratio={1.5} />)
    expect(out).toContain('preload="none"')
    expect(out).toContain('poster="https://shop.example/shop-api/assets/a"')
    expect(out).toContain('controls')
    expect(out).toContain('aria-label="How it drapes"')
    const playing = html('preview', <Video video={video} poster={photo} label="How it drapes" ratio={1.5} autoPlay />)
    expect(playing).toContain('controls')
    expect(playing).toContain('muted')
  })
})

describe('photo.ts', () => {
  it('has no client boundary and imports nothing from the client module, so a server component can call its decoders', async () => {
    const { readFile } = await import('node:fs/promises')
    const source = await readFile('src/platform/media/photo.ts', 'utf8')
    expect(source).not.toMatch(/^['"]use client['"]/)
    expect(source).not.toMatch(/from ['"]\.\/media['"]/)
  })
})

// Card #1105: a built page names a picture's copy on the asset host, and the Shop API's fresh answer names the same file.
describe('Image after a fresh answer', () => {
  // happy-dom calls every picture complete at no width, which a browser says only of one that failed.
  beforeEach(() => void vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false))
  afterEach(() => (cleanup(), vi.restoreAllMocks()))
  const at = (url: string) => photoSchema.parse({ alt: null, image: { url } })
  const copy = 'https://sf-assets.my-store.one/stores/s1/media/0b6f6a52-1c1e-4d8a-9b6e-6f1d0c2a3b4c'
  const shown = (container: HTMLElement) => container.querySelector('img')?.getAttribute('src')

  it('keeps the address it was built with while the answer names the same file, and takes a different file at once', () => {
    const built = at(copy)
    const fresh = at('https://shop.example/shop-api/assets/0b6f6a52-1c1e-4d8a-9b6e-6f1d0c2a3b4c')
    const other = at('https://shop.example/shop-api/assets/9a8b7c6d-1c1e-4d8a-9b6e-6f1d0c2a3b4c')
    if (!built || !fresh || !other) throw new Error('no photo')
    const { container, rerender } = render(<Provided mode="live"><Image image={built} alt="" ratio={1} /></Provided>)
    rerender(<Provided mode="live"><Image image={fresh} alt="" ratio={1} /></Provided>)
    expect(shown(container)).toBe(`${copy}/640.jpg`)
    rerender(<Provided mode="live"><Image image={other} alt="" ratio={1} /></Provided>)
    expect(shown(container)).toContain('/shop-api/assets/9a8b7c6d-')
  })

  it('takes at once any other address, even one ending in the same name', () => {
    const steps = ['https://a.example/img/hero.jpg', 'https://b.example/other/hero.jpg', 'https://b.example/other/hero.jpg?v=2', `https://a.example/x/${copy.slice(-36)}`]
    const photos = steps.map(at).filter((p) => p !== null)
    const [first] = photos
    if (!first || photos.length !== steps.length) throw new Error('no photo')
    const { container, rerender } = render(<Provided mode="preview"><Image image={first} alt="" ratio={1} /></Provided>)
    for (const [n, photo] of photos.entries()) {
      rerender(<Provided mode="preview"><Image image={photo} alt="" ratio={1} /></Provided>)
      expect(shown(container)).toBe(steps[n])
    }
  })
})

// Card #2041: Cloudflare stops resizing once the account's monthly limit is used up (429, err=9422).
describe('a live picture that fails to load', () => {
  const id = '0b6f6a52-1c1e-4d8a-9b6e-6f1d0c2a3b4c'
  const photoBase = 'https://sf-assets.my-store.one/stores/s1/media/'
  const copy = `${photoBase}${id}`
  const fresh = `https://shop.example/shop-api/assets/${id}`
  const at = (url: string) => {
    const found = photoSchema.parse({ alt: null, image: { url } })
    if (!found) throw new Error('no photo')
    return found
  }
  const live = (node: React.ReactNode, base: string | null = photoBase) => (
    <StorefrontProvider value={{ client: createShopClient(), store, locale: 'en-US', mode: 'live', poweredBy: null, photoBase: base }}>{node}</StorefrontProvider>
  )
  const img = (container: HTMLElement) => {
    const found = container.querySelector('img')
    if (!found) throw new Error('no img')
    return found
  }
  const resizedOf = (address: string, width = 640) => `/cdn-cgi/image/width=${width},quality=82,format=auto,onerror=redirect/${address}`
  let complete = { mockReturnValue: (_: boolean): unknown => undefined }
  beforeEach(() => {
    complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
  })
  afterEach(() => (cleanup(), vi.restoreAllMocks()))

  it('goes from its stored size to Cloudflare’s, then to the original, and stays there', () => {
    const { container } = render(live(<Image image={at(copy)} alt="" ratio={1} sizes="50vw" />))
    expect(img(container).getAttribute('src')).toBe(`${copy}/640.jpg`)
    expect(img(container).getAttribute('srcset')).toBe(`${copy}/320.jpg 320w, ${copy}/640.jpg 640w, ${copy}/1280.jpg 1280w`)
    fireEvent.error(img(container))
    expect(img(container).getAttribute('src')).toBe(resizedOf(copy))
    fireEvent.error(img(container))
    expect(img(container).getAttribute('src')).toBe(copy)
    expect(img(container).hasAttribute('srcset')).toBe(false)
    expect(img(container).hasAttribute('sizes')).toBe(false)
    fireEvent.error(img(container))
    expect(img(container).getAttribute('src')).toBe(copy)
  })

  it('moves on when it failed before the page’s script ran', () => {
    complete.mockReturnValue(true)
    const { container } = render(live(<Image image={at(copy)} alt="" ratio={1} />))
    expect(img(container).getAttribute('src')).toBe(resizedOf(copy))
  })

  it('starts again for another picture', () => {
    const other = `${photoBase}9a8b7c6d-1c1e-4d8a-9b6e-6f1d0c2a3b4c`
    const { container, rerender } = render(live(<Image image={at(copy)} alt="" ratio={1} />))
    fireEvent.error(img(container))
    rerender(live(<Image image={at(other)} alt="" ratio={1} />))
    expect(img(container).getAttribute('src')).toBe(`${other}/640.jpg`)
  })

  it('finds the stored sizes of a picture the Shop API names, as search, filters and load more do', () => {
    expect(img(render(live(<Image image={at(fresh)} alt="" ratio={1} />)).container).getAttribute('src')).toBe(`${copy}/640.jpg`)
    cleanup()
    // A page built by an older core names no folder.
    expect(img(render(live(<Image image={at(fresh)} alt="" ratio={1} />, null)).container).getAttribute('src')).toBe(resizedOf(fresh))
  })

  it('asks Cloudflare for three sizes only, a catalogue picture’s the same as its stored ones', () => {
    const widthsOf = (container: HTMLElement) => [...(img(container).getAttribute('srcset') ?? '').matchAll(/width=(\d+)/g)].map((m) => Number(m[1]))
    expect(widthsOf(render(live(<Image image={at(fresh)} alt="" ratio={1} />, null)).container)).toEqual([320, 640, 1280])
    cleanup()
    expect(widthsOf(render(live(<Picture stored={false} image={at(fresh)} alt="" ratio={1} />)).container)).toEqual([640, 1280, 1920])
  })

  it('asks for no stored size of a picture a publish stores none of', () => {
    expect(img(render(live(<Picture stored={false} image={at(fresh)} alt="" ratio={1} />)).container).getAttribute('src')).toBe(resizedOf(fresh))
  })

  it('falls back the same way for the small pictures of core’s sealed parts', () => {
    const { container } = render(live(<SmallPhoto address={fresh} alt="" />))
    expect(img(container).getAttribute('src')).toBe(`${copy}/320.jpg`)
    fireEvent.error(img(container))
    expect(img(container).getAttribute('src')).toBe(resizedOf(fresh, 320))
    fireEvent.error(img(container))
    expect(img(container).getAttribute('src')).toBe(fresh)
  })
})

describe('StoreLogo', () => {
  const withLogo = { ...store, logo: { url: 'https://shop.example/shop-api/assets/l' } }
  const logo = (mode: RenderMode, value: typeof store) =>
    renderToStaticMarkup(
      <StorefrontProvider value={{ client: createShopClient(), store: value, locale: 'en-US', mode, poweredBy: null }}>
        <StoreLogo className="logo" />
      </StorefrontProvider>,
    )

  it('shows the logo as it is, named by the store, loaded at once and never resized', () => {
    const live = logo('live', withLogo)
    expect(live).toContain('src="https://shop.example/shop-api/assets/l"')
    expect(live).toContain('alt="Juniper &amp; Co."')
    expect(live).not.toContain('loading=')
    expect(live).not.toContain('cdn-cgi')
  })

  it('shows the store’s name while it has no logo', () => {
    expect(logo('live', store)).toBe('Juniper &amp; Co.')
  })
})
