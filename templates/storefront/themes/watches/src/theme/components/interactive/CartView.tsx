'use client'

import { useState } from 'react'
import { clsx } from 'clsx'
import { CodeField, EditAnswers, FastrrButton, Image, LineAnswers, Link, OrderSummary, Price, useAvailableOffers, useCart, useStorefront, type CartLine } from '@shopevy/storefront-core/theme'
import { Notice } from '../Notice'
import { Retry } from './Retry'
import { shop } from '../styles/shop'
import { cart as styles } from '../styles/cart'

const Minus = () => (
  <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M6 12h12" />
  </svg>
)
const Plus = () => (
  <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M6 12h12M12 6v12" />
  </svg>
)

/** The cart page's body: its lines, the engine's summary, codes and the way to checkout, with each state it can be in. */
export const CartView = () => {
  const { store, locale, t } = useStorefront()
  const page = useCart()
  const offers = useAvailableOffers()
  const [codeNote, setCodeNote] = useState<{ code: string; words: string; refused: boolean } | null>(null)
  const applyOffer = async (code: string) => {
    if (await offers.apply(code)) setCodeNote({ code, words: t('shop.cart.codes.applied'), refused: false })
  }
  const codeWord = (state: string) =>
    state === 'APPLIED'
      ? t('shop.cart.codes.applied')
      : state === 'NOT_ELIGIBLE'
        ? t('shop.cart.codes.notEligible')
        : state === 'DOESNT_COMBINE'
          ? t('shop.cart.codes.doesntCombine')
          : state === 'SIGN_IN_REQUIRED'
            ? t('shop.cart.codes.signIn')
            : state === 'EXPIRED'
              ? t('shop.cart.codes.expired')
              : state === 'USED_UP'
                ? t('shop.cart.codes.usedUp')
                : state === 'ALREADY_USED'
                  ? t('shop.cart.codes.alreadyUsed')
                  : t('shop.cart.codes.invalid')
  const problemWords = (line: CartLine) =>
    line.problem === 'short' && line.available !== null ? t('shop.cart.problems.short', { count: line.available }) : line.problem === 'not_sold_here' ? t('shop.cart.problems.notSoldHere') : line.problem === 'check_answers' ? t('shop.cart.problems.checkAnswers') : line.problem ? t('shop.cart.problems.unavailable') : null

  if (page.status === 'loading') {
    return (
      <section className={clsx(shop.page, styles.page)} aria-busy="true">
        <h1 className={shop.title}>{t('shop.cart.title')}</h1>
        <p className={shop.srOnly}>{t('shop.cart.loading')}</p>
        <div className={styles.cart}>
          <ul className={styles.lines}>
            {[0, 1].map((i) => (
              <li key={i} className={styles.line}>
                <span className={shop.skeletonPhoto} />
                <div className={styles.info}>
                  <span className={shop.skeletonText} />
                  <span className={shop.skeletonShort} />
                </div>
              </li>
            ))}
          </ul>
          <aside className={styles.side}>
            <h2 className={styles.sideTitle}>{t('shop.cart.summary')}</h2>
            <span className={shop.skeletonText} />
            <span className={shop.skeletonText} />
            <span className={shop.skeletonShort} />
            <span className={shop.skeletonButton} />
          </aside>
        </div>
      </section>
    )
  }
  if (page.status === 'error') {
    return (
      <section className={clsx(shop.page, styles.page)}>
        <Notice main title={t('shop.cart.failed')} lead={t('shop.listing.failedLead')}>
          <Retry label={t('shop.listing.retry')} onRetry={page.retry} />
        </Notice>
      </section>
    )
  }
  const cart = page.cart
  if (!cart || cart.lines.length === 0) {
    return (
      <section className={clsx(shop.page, styles.page)}>
        <Notice main title={t('shop.cart.empty')} lead={t('shop.cart.emptyLead')}>
          <Link href="/collections/all/" className={shop.primary}>
            {t('shop.cart.keepShopping')}
          </Link>
        </Notice>
      </section>
    )
  }
  const blocked = cart.lines.some((l) => l.problem !== null)
  const stale = codeNote !== null && !codeNote.refused && !cart.codes.some((c) => c.state === 'APPLIED' && c.code.toUpperCase() === codeNote.code.toUpperCase())
  if (stale) setCodeNote(null)
  const note = stale ? null : codeNote
  return (
    <section className={clsx(shop.page, styles.page)}>
      <h1 className={shop.title}>{t('shop.cart.title')}</h1>
      {page.error ? (
        <p className={styles.alert} role="alert">
          {t('shop.cart.changeFailed')}
        </p>
      ) : null}
      <div className={styles.cart}>
        <ul className={styles.lines}>
          {cart.lines.map((line) => (
            <li key={line.lineId ?? line.versionId} className={clsx(styles.line, line.pending && styles.pending)}>
              {line.photo ? <Image image={line.photo} alt={line.name} ratio={0.8} sizes="88px" className={styles.photo} /> : <span className={styles.noPhoto} />}
              <div className={styles.info}>
                <div className={styles.top}>
                  {line.href ? (
                    <Link href={line.href} className={styles.name}>
                      {line.name}
                    </Link>
                  ) : (
                    <p className={styles.name}>{line.name}</p>
                  )}
                  {line.lineTotal ? <Price money={line.lineTotal} includesTax={store.pricesIncludeTax} locale={locale} t={t} className={styles.price} /> : null}
                </div>
                {line.versionName ? <p className={styles.version}>{line.versionName}</p> : null}
                <LineAnswers line={line} className={styles.version} />
                <EditAnswers line={line} className={styles.edit} />
                {line.gift ? <p className={styles.version}>{t('shop.cart.giftFor', { name: line.gift.recipientName, email: line.gift.recipientEmail })}</p> : null}
                {problemWords(line) ? <p className={styles.problem}>{problemWords(line)}</p> : null}
                <div className={styles.actions}>
                  <div className={styles.stepper} role="group" aria-label={t('shop.cart.quantity', { name: line.name })}>
                    <button type="button" className={styles.step} aria-label={t('shop.cart.less')} disabled={line.quantity <= 1} onClick={() => void page.setQuantity(line.versionId, line.quantity - 1, line.lineId)}>
                      <Minus />
                    </button>
                    <span className={styles.quantity} aria-live="polite">
                      {line.quantity}
                    </span>
                    <button type="button" className={styles.step} aria-label={t('shop.cart.more')} onClick={() => void page.setQuantity(line.versionId, line.quantity + 1, line.lineId)}>
                      <Plus />
                    </button>
                  </div>
                  <button type="button" className={styles.remove} onClick={() => void page.remove(line.versionId, line.lineId)}>
                    {t('shop.cart.remove')}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <aside className={styles.side}>
          <h2 className={styles.sideTitle}>
            {t('shop.cart.summary')}
          </h2>
          <OrderSummary cart={cart} at="cart" locale={locale} t={t} className={styles.summary} />
          {offers.status === 'loading' || offers.status === 'error' || offers.offers.length > 0 ? (
            <div className={styles.offers}>
              <h3 className={styles.offersTitle}>{t('shop.cart.offers.title')}</h3>
              {offers.status === 'loading' ? (
                <>
                  <span className={shop.skeletonShort} />
                  <p className={shop.srOnly}>{t('shop.cart.offers.loading')}</p>
                </>
              ) : null}
              {offers.status === 'error' ? (
                <p className={styles.offersNote} role="alert">
                  {t('shop.cart.offers.failed')}{' '}
                  <button type="button" className={styles.remove} onClick={offers.retry}>
                    {t('shop.listing.retry')}
                  </button>
                </p>
              ) : null}
              {offers.offers.length ? (
                <ul className={styles.offerList}>
                  {offers.offers.map((o) => (
                    <li key={o.code} className={styles.offer}>
                      <span className={styles.offerName}>{o.name}</span>
                      <span className={styles.offerSaves}>{t('shop.cart.offers.saves', { amount: o.savesText })}</span>
                      <span className={styles.offerCode}>{t('shop.cart.offers.code', { code: o.code })}</span>
                      <button type="button" className={styles.offerApply} disabled={offers.applying !== null} aria-label={t('shop.cart.offers.applyCode', { name: o.name })} onClick={() => void applyOffer(o.code)}>
                        {t('shop.cart.apply')}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {offers.refused ? (
                <p className={styles.problem} role="alert">
                  {offers.refused === 'UNKNOWN' ? t('shop.cart.changeFailed') : codeWord(offers.refused)}
                </p>
              ) : null}
            </div>
          ) : null}
          <CodeField
            label={t('shop.cart.code')}
            button={t('shop.cart.apply')}
            message={note?.words ?? null}
            refused={note?.refused ?? false}
            className={styles.code}
            onApply={async (code) => {
              const state = await page.applyCode(code)
              setCodeNote({ code, words: state ? codeWord(state) : t('shop.cart.changeFailed'), refused: state !== 'APPLIED' })
              return state === 'APPLIED'
            }}
          />
          {cart.codes.length ? (
            <ul className={styles.codes}>
              {cart.codes.map((c) => (
                <li key={c.code} className={styles.chip}>
                  <span>{c.code}</span>
                  <button type="button" className={styles.remove} aria-label={t('shop.cart.removeCode', { code: c.code })} onClick={() => void page.removeCode(c.code)}>
                    {t('shop.cart.remove')}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {blocked ? (
            <>
              <p className={styles.problem}>{t('shop.cart.blocked')}</p>
              <button type="button" className={clsx(shop.primaryBase, styles.checkout)} disabled>
                {t('shop.cart.checkout')}
              </button>
            </>
          ) : (
            <Link href="/checkout/" className={clsx(shop.primaryBase, styles.checkout)}>
              {t('shop.cart.checkout')}
            </Link>
          )}
          {blocked ? null : <FastrrButton className={clsx(shop.secondary, styles.checkout)} errorClassName={styles.problem} />}
        </aside>
      </div>
    </section>
  )
}
