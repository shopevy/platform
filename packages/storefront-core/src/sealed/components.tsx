'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useStayInFrame } from '../platform/browser/link'
import { useStoreHref } from '../platform/browser/router'
import { isTracking, onTrackerStarted, readConsent, writeConsent, type ConsentChoice } from '../platform/consent/consent'
import type { Translate } from '../platform/i18n/i18n'
import { formatMoney, type Money } from '../pricing/money'
import { useRegisterAgeBox } from './ageBox'
import { focusedElement, showInTopLayer } from './element'
import { Sealed } from './Sealed'

// The sealed components (storefront ARCHITECTURE §2.1, §3.5; DESIGN §3). A theme places them and styles
// them through `className`, the --df-* custom properties and their ::part names, never their insides.

type Styled = { className?: string }

export type PriceProps = Styled & { money: Money; compareAt?: Money | null; to?: Money | null; includesTax: boolean; locale: string; t: Translate }

const higher = (a: Money, b: Money) => a.currency === b.currency && BigInt(a.amount) > BigInt(b.amount)

/** The price with its tax label; a compare-at price only as the engine returns it, in the same currency. `to` makes it a range (one tax label, no compare-at). Parts: amount, was, tax. */
export const Price = ({ money, compareAt, to, includesTax, locale, t, className }: PriceProps) => {
  const range = to && higher(to, money) ? to : null
  return (
    <Sealed part="price" className={className}>
      <span className="price">
        <span part="amount">{range ? `${formatMoney(money, locale)} – ${formatMoney(range, locale)}` : formatMoney(money, locale)}</span>
        {!range && compareAt && higher(compareAt, money) ? <s part="was">{formatMoney(compareAt, locale)}</s> : null}{' '}
        <span part="tax">{t(includesTax ? 'price.inclTax' : 'price.plusTax')}</span>
      </span>
    </Sealed>
  )
}

/** In the top layer at the top of the page, its height held in the page. Part: banner. */
export const PreviewBanner = ({ t, className }: Styled & { t: Translate }) => {
  const banner = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => showInTopLayer(banner.current))
  return (
    <Sealed part="preview" className={className} reserve>
      <p ref={banner} part="banner" popover="manual" role="status">
        {t('preview.banner')}
      </p>
    </Sealed>
  )
}

const ShopevyMark = () => (
  <svg part="mark" viewBox="3 12 58 40" aria-hidden="true" focusable="false">
    <path d="M5 32 L22 14 H53 a6 6 0 0 1 6 6 V44 a6 6 0 0 1 -6 6 H22 Z" fill="#5B3DF5" stroke="#5B3DF5" strokeWidth="2" strokeLinejoin="round" />
    <circle cx="19" cy="32" r="3.8" fill="#FFFFFF" />
    <path d="M28 41 L36 33 L42 37 L52 26" fill="none" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M46 25.5 H52.5 V32" fill="none" stroke="#FF7A59" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const shopevySite = 'https://www.shopevy.com/in/'

/** Parts: line, and mark: the Shopevy mark, drawn only beside the Shopevy name (the brand publishing.ts sends), whose line links to Shopevy's site. */
export const PoweredBy = ({ brand, t, className }: Styled & { brand: string | null; t: Translate }) =>
  brand === 'Shopevy' ? (
    <Sealed part="powered" className={className}>
      <a part="line" href={shopevySite} target="_blank" rel="noreferrer noopener">
        <ShopevyMark />
        {t('powered.by', { brand })}
      </a>
    </Sealed>
  ) : brand ? (
    <Sealed part="powered" className={className}>
      <span part="line">{t('powered.by', { brand })}</span>
    </Sealed>
  ) : null

export type LegalNotice = { title: string; body: string }

/** The store's legal and compliance notices for its markets, as the Shop API gives them. Parts: section, title, body. */
export const LegalNotices = ({ notices, t, className }: Styled & { notices: readonly LegalNotice[]; t: Translate }) =>
  notices.length ? (
    <Sealed part="legal" className={className}>
      <section part="section" aria-label={t('legal.title')}>
        {notices.map((n, i) => (
          // Two markets may share a title, and a notice must never be dropped.
          <div key={i}>
            <h2 part="title">{n.title}</h2>
            <p part="body">{n.body}</p>
          </div>
        ))}
      </section>
    </Sealed>
  ) : null

export type AgeConfirmationProps = Styled & { needed: boolean; checked: boolean; onChange: (checked: boolean) => void; t: Translate }

/** The tick box a cart with an age-restricted product needs before it can be ordered (#1443); nothing for any other cart. Part: box. */
export const AgeConfirmation = ({ needed, checked, onChange, t, className }: AgeConfirmationProps) => {
  useRegisterAgeBox(needed)
  return needed ? (
    <Sealed part="age" className={className}>
      <label part="box">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {t('checkout.age.confirm')}
      </label>
    </Sealed>
  ) : null
}

export type Crumb = { label: string; href: string }

// A crumb clicked in the studio frame stays in it, as core's Link does (AI-STUDIO §8).
const CrumbLink = ({ crumb }: { crumb: Crumb }) => (
  <a part="link" href={useStoreHref(crumb.href)} onClick={useStayInFrame(crumb.href)}>
    {crumb.label}
  </a>
)

/** The trail to this page, its last crumb the page itself (ARCHITECTURE §8). Parts: list, item, link, current. */
export const Breadcrumbs = ({ crumbs, t, className }: Styled & { crumbs: readonly Crumb[]; t: Translate }) =>
  crumbs.length ? (
    <Sealed part="breadcrumbs" className={className}>
      <nav aria-label={t('breadcrumbs.label')}>
        <ol part="list">
          {crumbs.map((c, i) => (
            <li key={c.href} part="item">
              {i === crumbs.length - 1 ? (
                <span part="current" aria-current="page">
                  {c.label}
                </span>
              ) : (
                <CrumbLink crumb={c} />
              )}
            </li>
          ))}
        </ol>
      </nav>
    </Sealed>
  ) : null

const reopeners = new Set<() => void>()

const useTracking = () => useSyncExternalStore(onTrackerStarted, isTracking, () => false)

/** Opens the consent banner again with the saved choice, so a shopper can change or withdraw it. */
export const openConsentSettings = () => reopeners.forEach((open) => open())

/** The "Cookie settings" button a theme places in its footer; it reopens the banner, and is hidden like it. Part: button. */
export const ConsentSettingsButton = ({ t, className }: Styled & { t: Translate }) =>
  useTracking() ? (
    <Sealed part="consent-settings" className={className}>
      <button type="button" part="button" onClick={openConsentSettings}>
        {t('consent.settings')}
      </button>
    </Sealed>
  ) : (
    <Sealed part="consent-settings" className={className} shown={false} />
  )

/**
 * Asks before any analytics or marketing cookie, once a tracker has started on the page, and remembers the answer (storefront ARCHITECTURE §8), in
 * the top layer at the foot of the page. Not modal, so it takes no focus until the shopper opens a step.
 * Parts: banner, title, body, choice, button.
 */
export const ConsentBanner = ({ t, onChange, className }: Styled & { t: Translate; onChange?: (choice: ConsentChoice) => void }) => {
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState(false)
  const [draft, setDraft] = useState({ analytics: false, marketing: false })
  const tracking = useTracking()
  const banner = useRef<HTMLElement>(null)
  const firstChoice = useRef<HTMLInputElement>(null)
  const firstButton = useRef<HTMLButtonElement>(null)
  const openedFrom = useRef<HTMLElement | null>(null)
  useEffect(() => {
    setOpen(readConsent() === null)
    const reopen = () => {
      const focused = focusedElement(document)
      openedFrom.current = focused instanceof HTMLElement ? focused : null
      const saved = readConsent()
      setDraft({ analytics: saved?.analytics ?? false, marketing: saved?.marketing ?? false })
      setCustom(saved !== null)
      setOpen(true)
    }
    reopeners.add(reopen)
    return () => {
      reopeners.delete(reopen)
    }
  }, [])
  useLayoutEffect(() => showInTopLayer(banner.current))
  useEffect(() => {
    if (open && custom) firstChoice.current?.focus()
  }, [open, custom])
  // Always rendered, marked closed once answered, so a static page still carries it.
  if (!open || !tracking) return <Sealed part="consent" className={className} shown={false} />
  const decide = (c: Omit<ConsentChoice, 'at'>) => {
    const saved = writeConsent(c)
    setOpen(false)
    setCustom(false)
    onChange?.(saved)
    openedFrom.current?.focus()
    openedFrom.current = null
  }
  const back = () => {
    setCustom(false)
    requestAnimationFrame(() => firstButton.current?.focus())
  }
  return (
    <Sealed part="consent" className={className}>
      <section ref={banner} part="banner" popover="manual" role="region" aria-labelledby="df-consent-title">
        <h2 id="df-consent-title" part="title">
          {t('consent.title')}
        </h2>
        <p part="body">{t('consent.body')}</p>
        {custom ? (
          <>
            {(['analytics', 'marketing'] as const).map((k, i) => (
              <label key={k} part="choice">
                <input ref={i === 0 ? firstChoice : undefined} type="checkbox" checked={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })} /> {t(k === 'analytics' ? 'consent.analytics' : 'consent.marketing')}
              </label>
            ))}
            <div className="actions">
              <button type="button" part="button" onClick={() => decide(draft)}>
                {t('consent.save')}
              </button>
              <button type="button" part="button" onClick={back}>
                {t('consent.back')}
              </button>
            </div>
          </>
        ) : (
          <div className="actions">
            <button ref={firstButton} type="button" part="button" onClick={() => decide({ analytics: false, marketing: false })}>
              {t('consent.rejectAll')}
            </button>
            <button type="button" part="button" onClick={() => setCustom(true)}>
              {t('consent.customize')}
            </button>
            <button type="button" part="button" onClick={() => decide({ analytics: true, marketing: true })}>
              {t('consent.acceptAll')}
            </button>
          </div>
        )}
      </section>
    </Sealed>
  )
}
