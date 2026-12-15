'use client'

import { useState } from 'react'
import { z } from 'zod'
import { mayHaveCart, useCartState } from '../cart/cart'
import { ShopApiError } from '../platform/api/client'
import { inMarket } from '../platform/browser/market'
import type { MessageKey } from '../platform/i18n/messages'
import { useShopData } from '../platform/render/data'
import { useStorefront } from '../platform/store/context'
import { DrawnByCore, useThemePlacedAgeBox } from '../sealed/ageBox'
import { AgeConfirmation } from '../sealed/components'
import { useCheckoutState } from './checkout'
import { browserSdk } from './payments'

// Shiprocket Checkout ("Fastrr") beside the store's own checkout (storefront ARCHITECTURE §2.1 `checkout`): its script and
// styles load only when the shopper opens it, and its order reaches the order's page later, by Fastrr's webhook.

const https = z.string().refine((value) => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
})
const offeredQuery = `query Fastrr { fastrrCheckout { scriptUrl stylesUrl } }`
const offeredSchema = z.object({ fastrrCheckout: z.object({ scriptUrl: https, stylesUrl: https }).nullish() })
const startMutation = `mutation StartFastrr($ageConfirmed: Boolean) { startFastrrCheckout(ageConfirmed: $ageConfirmed) { token } }`
const startSchema = z.object({ startFastrrCheckout: z.object({ token: z.string().min(1) }) })

/** Loads Fastrr's script and stylesheet once each; tests give their own. */
export type FastrrLoader = { script: (url: string) => Promise<void>; styles: (url: string) => Promise<void> }

const sheets = new Map<string, Promise<void>>()
const browserLoader: FastrrLoader = {
  script: browserSdk.script,
  styles: (url) => {
    let found = sheets.get(url)
    if (!found) {
      found = new Promise<void>((resolve, reject) => {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = url
        link.onload = () => resolve()
        link.onerror = () => {
          sheets.delete(url)
          reject(new Error('Shiprocket Checkout could not be reached.'))
        }
        document.head.appendChild(link)
      })
      sheets.set(url, found)
    }
    return found
  },
}

export const fastrrLoader: { current: FastrrLoader } = { current: browserLoader }

type FastrrEvent = { exitCheckout?: boolean } | null | undefined
type FastrrWindow = { HeadlessCheckout?: { addToCart?: (event: undefined, token: string, options: { fallbackUrl: string }, onEvent: (event: FastrrEvent) => void) => void } }

// Fastrr sends the shopper to `/order/{cart id}/` before its webhook has placed the order; the page waits for it then.
const markerOf = (cartId: string) => `df-fastrr:${cartId}`

const remember = (cartId: string) => {
  try {
    sessionStorage.setItem(markerOf(cartId), '1')
  } catch {
    // Storage refused: the order's page still knows Fastrr by its `oid` parameter.
  }
}

/** The order's page was reached from Shiprocket Checkout: Fastrr's `oid` parameter, or this tab opened it for that cart. */
export const cameFromFastrr = (orderId: string): boolean => {
  if (typeof location === 'undefined') return false
  if (new URLSearchParams(location.search).has('oid')) return true
  try {
    return sessionStorage.getItem(markerOf(orderId)) !== null
  } catch {
    return false
  }
}

export const forgetFastrr = (orderId: string) => {
  try {
    sessionStorage.removeItem(markerOf(orderId))
  } catch {
    // Nothing kept.
  }
}

export type FastrrCheckout = {
  /** The store offers Shiprocket Checkout and there is a cart to pay. */
  offered: boolean
  /** Fastrr's checkout is being started or loaded. */
  busy: boolean
  /** The last refusal's code: METHOD_UNAVAILABLE (use the store's own checkout), AGE_CONFIRMATION_REQUIRED, NOT_FOUND, …; PAYMENT_UNAVAILABLE when Fastrr didn't load. */
  error: string | null
  /** As `useCheckout`'s: the order is started with `ageConfirmed` once ticked (#1443). */
  needsAgeConfirmation: boolean
  ageConfirmed: boolean
  confirmAge: (confirmed: boolean) => void
  /** Opens Fastrr's window for this cart; in the studio frame it does nothing. */
  open: () => Promise<void>
}

export const useFastrr = (): FastrrCheckout => {
  const { client, mode } = useStorefront()
  const { store: carts, cart } = useCartState()
  const { store, state } = useCheckoutState()
  const offer = useShopData(mayHaveCart() ? 'fastrrCheckout' : null, (c) => c.query(offeredQuery, offeredSchema))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const assets = offer.data?.fastrrCheckout ?? null
  const needsAgeConfirmation = cart?.needsAgeConfirmation ?? false
  return {
    offered: assets !== null && cart !== null && cart.lines.length > 0,
    busy,
    error,
    needsAgeConfirmation,
    ageConfirmed: state.ageConfirmed,
    confirmAge: (confirmed) => store.set({ ageConfirmed: confirmed }),
    open: async () => {
      if (mode === 'studio' || busy || !assets || !cart) return
      if (needsAgeConfirmation && !store.get().ageConfirmed) return setError('AGE_CONFIRMATION_REQUIRED')
      setBusy(true)
      setError(null)
      try {
        const { token } = (await client.query(startMutation, startSchema, needsAgeConfirmation ? { ageConfirmed: true } : {})).startFastrrCheckout
        await Promise.all([fastrrLoader.current.styles(assets.stylesUrl), fastrrLoader.current.script(assets.scriptUrl)])
        const fastrr = (globalThis as FastrrWindow).HeadlessCheckout
        if (!fastrr || typeof fastrr.addToCart !== 'function') throw new Error('Shiprocket Checkout could not load.')
        remember(cart.id)
        fastrr.addToCart(undefined, token, { fallbackUrl: `${location.origin}${inMarket('/checkout/')}` }, (event) => {
          if (event?.exitCheckout) void carts.reload()
        })
      } catch (e) {
        setError(e instanceof ShopApiError ? e.code : 'PAYMENT_UNAVAILABLE')
      } finally {
        setBusy(false)
      }
    },
  }
}

const refusalWords: Record<string, MessageKey> = {
  METHOD_UNAVAILABLE: 'checkout.fastrr.unavailable',
  AGE_CONFIRMATION_REQUIRED: 'checkout.fastrr.age',
  NOT_READY: 'checkout.fastrr.notReady',
  NOT_FOUND: 'checkout.fastrr.expired',
}

/**
 * "Checkout with Shiprocket", in core's words, beside the store's own checkout; nothing where the store doesn't offer it.
 * The theme styles it; an age-restricted cart gets the age box above it unless the theme placed one (#1443).
 */
export const FastrrButton = ({ className, errorClassName }: { className?: string; errorClassName?: string }) => {
  const { t, mode } = useStorefront()
  const fastrr = useFastrr()
  const themePlacedBox = useThemePlacedAgeBox()
  if (!fastrr.offered) return null
  return (
    <>
      {fastrr.needsAgeConfirmation && !themePlacedBox ? (
        <DrawnByCore.Provider value>
          <AgeConfirmation needed checked={fastrr.ageConfirmed} onChange={fastrr.confirmAge} t={t} />
        </DrawnByCore.Provider>
      ) : null}
      <button type="button" className={className} aria-busy={fastrr.busy} disabled={mode === 'studio' || fastrr.busy || (fastrr.needsAgeConfirmation && !fastrr.ageConfirmed)} onClick={() => void fastrr.open()}>
        {fastrr.busy ? t('checkout.fastrr.opening') : t('checkout.fastrr.button')}
      </button>
      {fastrr.error ? (
        <p className={errorClassName} role="alert">
          {t(refusalWords[fastrr.error] ?? 'checkout.fastrr.failed')}
        </p>
      ) : null}
    </>
  )
}
