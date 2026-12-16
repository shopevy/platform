'use client'

import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { useInView, useReducedMotion } from '../browser/hooks'
import { studioBasePath } from '../render/studio'
import { useOptionalStorefront, useStorefront, type RenderMode } from '../store/context'
import type { Photo, VideoFile } from './photo'

// Next inlines this literal in every bundle; core's tsconfig loads no Node types.
declare const process: { env: { NODE_ENV?: string } }

/** The sizes a publish stores beside each catalogue picture's copy (LIVE-SHOP §4 step 12), as apps/api's `photoWidths`. */
const storedWidths = [320, 640, 1280] as const
// Cloudflare bills each size of each picture every month, so it is asked for three (#2041); banners run wider than products.
const wideWidths = [640, 1280, 1920] as const
// `onerror=redirect` answers with the original when Cloudflare can't resize, but only within the asset host's own zone (#2041).
const resized = (source: string, width: number) => `/cdn-cgi/image/width=${width},quality=82,format=auto,onerror=redirect/${source}`

/** In the studio frame the shop's files are asked for under `/__studio/{session}/`, since the frame carries no cookie (AI-STUDIO §3 step 6). */
export const frameAddress = (address: string, base: string | null): string => {
  if (!base) return address
  try {
    const { pathname } = new URL(address, 'https://frame.invalid')
    return pathname.startsWith('/shop-api/') ? `${base}${pathname.slice(1)}` : address
  } catch {
    return address
  }
}

// The catalogue file the Shop API's `/shop-api/assets/{id}` and a built page's copy of it name (LIVE-SHOP §5 step 7).
const catalogueFile = /(?:\/shop-api\/assets|\/media)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
const fileOf = (address: string): string | null => catalogueFile.exec(address)?.[1] ?? null

/** The first address given for a catalogue file: a built page keeps its copy when the Shop API's fresh answer names it too. */
const useSteadyAddress = (address: string): string => {
  const [kept, keep] = useState(address)
  const file = fileOf(address)
  const same = kept === address || (file !== null && fileOf(kept) === file)
  if (!same) keep(address)
  return same ? kept : address
}

type Source = { src: string; srcSet?: string }

/**
 * Where a picture is asked for, in order (ARCHITECTURE §2.1): the size the publish stored, Cloudflare's resizer, the
 * original. A preview shows the original, and so does a clone's `next dev`, which has no Cloudflare in front of it.
 */
const sourcesOf = (address: string, mode: RenderMode | undefined, photoBase: string | null, stored: boolean, small: boolean): Source[] => {
  if (mode === 'studio') return [{ src: frameAddress(address, studioBasePath(import.meta.url)) }]
  if (mode !== 'live' || process.env.NODE_ENV === 'development') return [{ src: address }]
  const file = stored ? fileOf(address) : null
  const copy = file === null ? null : address.includes('/shop-api/assets/') ? photoBase && `${photoBase}${file}` : address
  const set = (sizes: readonly number[], at: (width: number) => string) => sizes.map((w) => `${at(w)} ${w}w`).join(', ')
  const storedAt = (width: number) => `${copy}/${width}.jpg`
  const resizedAt = (width: number) => resized(address, width)
  const inSizes = (sizes: readonly number[], at: (width: number) => string): Source => (small ? { src: at(storedWidths[0]) } : { src: at(640), srcSet: set(sizes, at) })
  return [
    ...(copy ? [inSizes(storedWidths, storedAt)] : []),
    inSizes(stored ? storedWidths : wideWidths, resizedAt),
    { src: address },
  ]
}

/** The first of `sources` that loads: each failure moves to the next, and the last one stays. */
const useLoadingSource = (address: string, sources: readonly Source[]) => {
  const ref = useRef<HTMLImageElement>(null)
  const [failed, setFailed] = useState({ address, count: 0 })
  const at = Math.min(failed.address === address ? failed.count : 0, sources.length - 1)
  const onError = () => {
    if (at + 1 < sources.length) setFailed({ address, count: at + 1 })
  }
  const failedEarly = useRef(onError)
  // A built page's picture may fail before React listens, and its error event is gone by then.
  useEffect(() => {
    const img = ref.current
    if (img?.currentSrc && img.complete && img.naturalWidth === 0) failedEarly.current()
  }, [])
  return { source: sources[at] ?? { src: address }, ref, onError }
}

/** A small picture core draws in its own sealed parts: the smallest size live, then as <Image> falls back. */
export const SmallPhoto = ({ address, ...img }: { address: string } & Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'srcSet' | 'onError'>) => {
  const storefront = useOptionalStorefront()
  const { source, ref, onError } = useLoadingSource(address, sourcesOf(address, storefront?.mode, storefront?.photoBase ?? null, true, true))
  return <img {...img} {...source} ref={ref} onError={onError} />
}

export type ImageProps = {
  image: Photo
  alt: string
  /** Width over height, which sets the width and height the browser reserves before the picture arrives. */
  ratio: number
  /** How wide the picture shows, as a sizes list; the full width when left out. */
  sizes?: string
  className?: string
}

/** `stored`: whether a publish stores sizes of this picture, as it does of the catalogue's and not of the theme's or a merchant's choice. */
export const Picture = ({ image, alt, ratio, sizes = '100vw', className, stored }: ImageProps & { stored: boolean }) => {
  const { mode, photoBase } = useStorefront()
  const address = useSteadyAddress(image.url)
  const { source, ref, onError } = useLoadingSource(address, sourcesOf(address, mode, photoBase ?? null, stored, false))
  const height = Math.round(1200 / (ratio > 0 ? ratio : 1))
  return (
    <img
      {...source}
      ref={ref}
      onError={onError}
      sizes={source.srcSet ? sizes : undefined}
      width={1200}
      height={height}
      alt={alt}
      loading={image.main ? 'eager' : 'lazy'}
      fetchPriority={image.main ? 'high' : 'auto'}
      decoding="async"
      className={className}
    />
  )
}

/** Width and height always set, resized on the live site, lazy unless it is the page's main picture. */
export const Image = (props: ImageProps) => <Picture {...props} stored />

/**
 * The store's logo from Site settings › Brand, or its name while it has none. Loaded at once and never resized (a logo
 * may be an SVG); the theme's CSS sets its height.
 */
export const StoreLogo = ({ className }: { className?: string }) => {
  const { store, mode } = useStorefront()
  if (!store.logo) return <>{store.name}</>
  const source = mode === 'studio' ? frameAddress(store.logo.url, studioBasePath(import.meta.url)) : store.logo.url
  return <img src={source} alt={store.name} decoding="async" className={className} />
}

export type VideoProps = {
  video: VideoFile
  poster: Photo
  label: string
  /** Plays muted and looped while on screen, unless the shopper asked for less motion; otherwise it waits for a press. */
  autoPlay?: boolean
  ratio: number
  className?: string
}

/** Never preloaded, paused off screen and under reduced motion, with its poster as its picture; its controls always show, so a playing video can be paused (WCAG 2.2.2). */
export const Video = ({ video, poster, label, autoPlay = false, ratio, className }: VideoProps) => {
  const element = useRef<HTMLVideoElement>(null)
  const seen = useInView(element)
  const still = useReducedMotion()
  const playing = autoPlay && seen && !still
  useEffect(() => {
    const v = element.current
    if (!v) return
    if (playing) void v.play().catch(() => undefined)
    else v.pause()
  }, [playing])
  return (
    <video
      ref={element}
      poster={poster.url}
      preload="none"
      muted={autoPlay}
      loop={autoPlay}
      playsInline
      controls
      width={1200}
      height={Math.round(1200 / (ratio > 0 ? ratio : 1))}
      aria-label={label}
      className={className}
    >
      <source src={video.url} />
    </video>
  )
}
