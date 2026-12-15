'use client'

import { Link, OrderSummary, PaymentElement, useOrder, useStorefront } from '@shopevy/storefront-core/theme'
import { DeliveryTracking } from '../DeliveryTracking'
import { Notice } from '../Notice'
import { OrderPill } from '../OrderPill'
import { PaymentMethod } from '../PaymentMethod'
import { Retry } from './Retry'
import { shop } from '../styles/shop'
import { order as styles } from '../styles/order'

/**
 * The order's page (`/order/{id}/`), as D1's order confirmation: where it stands, what to do next, and what was charged;
 * `inAccount`, the same order in the account (`/account/orders/{id}/`), headed by its number.
 */
export const OrderView = ({ inAccount = false }: { inAccount?: boolean }) => {
  const { locale, t } = useStorefront()
  const page = useOrder()

  if (page.awaitingOrder) {
    return (
      <section className={shop.page} aria-busy="true">
        <Notice main title={t('order.confirming')} lead={t('order.confirmingLead')} />
      </section>
    )
  }
  if (page.status === 'loading') {
    return (
      <section className={shop.page} aria-busy="true">
        <h1 className={shop.srOnly}>{t('shop.order.loading')}</h1>
        <div className={styles.order}>
          <div className={styles.main}>
            <div className={styles.head}>
              <span className={shop.skeletonTitle} />
              <span className={shop.skeletonShort} />
            </div>
            <div className={styles.card}>
              <span className={shop.skeletonText} />
              <span className={shop.skeletonText} />
              <span className={shop.skeletonShort} />
            </div>
          </div>
          <aside className={styles.side}>
            {[0, 1, 2].map((i) => (
              <span key={i} className={shop.skeletonText} />
            ))}
            <span className={shop.skeletonShort} />
          </aside>
        </div>
      </section>
    )
  }
  if (page.status === 'error') {
    return (
      <section className={shop.page}>
        <Notice main title={t('shop.order.failed')} lead={t('shop.listing.failedLead')}>
          <Retry label={t('shop.listing.retry')} onRetry={page.retry} />
        </Notice>
      </section>
    )
  }
  const order = page.order
  if (!order) {
    return (
      <section className={shop.page}>
        <Notice main title={t('shop.order.missing')} lead={t('shop.order.missingLead')}>
          <Link href="/" className={shop.primary}>
            {t('shop.order.keepShopping')}
          </Link>
        </Notice>
      </section>
    )
  }
  const awaiting = !order.cancelled && order.payment === 'awaiting'
  return (
    <section className={shop.page}>
      <div className={styles.order}>
        <div className={styles.main}>
          <div className={styles.head}>
            {inAccount ? (
              <Link href="/account/" className={styles.back}>
                {t('shop.order.backToAccount')}
              </Link>
            ) : null}
            <OrderPill order={order} />
            <h1 className={styles.title}>{order.cancelled ? t('shop.order.cancelledTitle') : inAccount ? t('shop.order.summary', { number: order.number }) : t('shop.order.title')}</h1>
            {order.cancelled ? <p className={styles.lead}>{t('shop.order.cancelledLead', { number: order.number })}</p> : inAccount ? null : <p className={styles.lead}>{t('shop.order.lead', { number: order.number })}</p>}
          </div>
          {awaiting && order.method === 'bank_transfer' ? (
            <div className={styles.card}>
              <h2 className={styles.cardTitle}>{t('shop.order.transferTitle')}</h2>
              <p className={styles.note}>{order.payBy ? t('shop.order.transferBy', { number: order.number, date: order.payBy }) : t('shop.order.transferRef', { number: order.number })}</p>
              {order.instructions ? <p className={styles.instructions}>{order.instructions}</p> : null}
            </div>
          ) : null}
          {awaiting && order.method === 'cod' ? <p className={styles.info}>{t('shop.order.cod')}</p> : null}
          {!order.cancelled && order.payment === 'confirming' ? (
            <div className={styles.card}>
              <p className={styles.note} role="status">
                {t('shop.order.confirming')}
              </p>
              <div className={styles.actions}>
                <Retry label={t('shop.order.checkAgain')} onRetry={page.retry} />
                {page.payAgain ? (
                  <button type="button" className={shop.primary} onClick={page.payAgain}>
                    {t('shop.order.payAgain')}
                  </button>
                ) : null}
              </div>
              <PaymentElement t={t} />
            </div>
          ) : null}
          {!order.cancelled && order.tracking ? <DeliveryTracking tracking={order.tracking} /> : null}
          {!order.cancelled && order.shipments?.length ? (
            <div className={styles.card}>
              {order.shipments.map((s, i) => (
                <p key={i} className={styles.note}>
                  {s.courier ? t('shop.order.shipment', { courier: s.courier }) : t('shop.order.shipmentNoCourier')} {s.url ? <Link href={s.url}>{s.number}</Link> : s.number}
                </p>
              ))}
            </div>
          ) : null}
          {order.downloads.length > 0 ? (
            <div className={styles.card}>
              <h2 className={styles.cardTitle}>{t('shop.order.downloads')}</h2>
              <ul className={styles.list}>
                {order.downloads.map((d, i) => (
                  <li key={i} className={styles.item}>
                    {d.url ? (
                      <Link href={d.url} className={shop.secondary}>
                        {t('shop.order.download', { name: d.name })}
                      </Link>
                    ) : (
                      <span>{d.name}</span>
                    )}
                    {d.usesLeft !== null && d.until ? <span className={styles.note}>{t('shop.order.downloadLeft', { count: d.usesLeft, date: d.until })}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {order.licenceKeys.length > 0 ? (
            <div className={styles.card}>
              <h2 className={styles.cardTitle}>{t('shop.order.keys')}</h2>
              <dl className={styles.facts}>
                {order.licenceKeys.map((k, i) => (
                  <div key={i}>
                    <dt>{k.name}</dt>
                    <dd className={styles.key}>{k.key}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          {order.lines.flatMap((l, i) =>
            l.gift ? [
              <p key={i} className={styles.info}>
                {l.gift.sendOn ? t('shop.order.giftOn', { name: l.gift.recipientName, date: l.gift.sendOn }) : t('shop.order.giftNow', { name: l.gift.recipientName })}
              </p>,
            ] : [],
          )}
          <div className={styles.card}>
            <dl className={styles.facts}>
              {order.delivery ? (
                <div>
                  <dt>{t('shop.order.method')}</dt>
                  <dd>{order.delivery}</dd>
                </div>
              ) : null}
              {order.method ? (
                <div>
                  <dt>{t('shop.checkout.payment')}</dt>
                  <dd>{order.cardPayment ? t(order.cardPayment.provider === 'cashfree' ? 'shop.order.providerCashfree' : 'shop.order.providerRazorpay') : <PaymentMethod provider={order.method} />}</dd>
                </div>
              ) : null}
              {order.cardPayment ? (
                <div>
                  <dt>{t('shop.order.transactionId')}</dt>
                  <dd>{order.cardPayment.transactionId}</dd>
                </div>
              ) : null}
            </dl>
          </div>
          <div className={styles.actions}>
            {order.invoice ? (
              <Link href={order.invoice.url} className={shop.secondary}>
                {t('shop.order.invoice', { number: order.invoice.number })}
              </Link>
            ) : null}
            <Link href="/" className={shop.secondary}>
              {t('shop.order.keepShopping')}
            </Link>
          </div>
        </div>
        <aside className={styles.side}>
          <h2 className={styles.sideTitle}>{inAccount ? t('shop.checkout.summary') : t('shop.order.summary', { number: order.number })}</h2>
          <OrderSummary order={order} locale={locale} t={t} className={styles.summary} />
        </aside>
      </div>
    </section>
  )
}
