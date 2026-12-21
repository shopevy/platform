import type { ReactNode } from 'react'
import { ConsentBanner, ConsentSettingsButton, Link, MarketPicker, PoweredBy, PreviewBanner, SearchField, StoreLogo, useCart, useCollections, useMenu, useStorefront, useWishlist, type MenuItem } from '@shopevy/storefront-core/theme'
import { Menu } from './interactive/Menu'
import { NavItem } from './interactive/NavItem'
import { layout as styles } from './styles/layout'

export const Layout = ({ children }: { children: ReactNode }) => {
  const { store, t, mode, poweredBy } = useStorefront()
  // `first: 20` matches the home page's request, so both share one answer.
  const { collections: fetched, status } = useCollections({ first: 20 })
  const collections = status === 'ready' ? fetched : []
  // Without a menu of its own, the store's collections are its menu.
  const own = useMenu()
  const menu = own.items.length ? own : { ...own, items: collections.map((c): MenuItem => ({ id: c.id, label: c.name, href: c.href, children: [] })) }
  const { count } = useCart()
  const { count: wished } = useWishlist()
  const whatsapp = store.social.find((s) => s.network === 'whatsapp')
  return (
    <div className={styles.shell}>
      {mode === 'live' ? null : <PreviewBanner t={t} className={styles.preview} />}
      <header className={styles.header}>
        <div className={styles.bar}>
          <Link href="/" className={styles.brand}>
            <StoreLogo className={styles.logo} />
          </Link>
          <div className={styles.searchSlot}>
            <SearchField label={t('common.tools.search')} placeholder={t('common.tools.searchPrompt')} button={t('common.tools.search')} value="" suggest={4} className={styles.search} />
          </div>
          <div className={styles.tools}>
            <MarketPicker className={styles.market} />
            <Link href="/account/" className={styles.tool}>
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="8.5" r="3.8" />
                <path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" />
              </svg>
              <span className={styles.toolWord} aria-hidden="true">
                {t('common.tools.account')}
              </span>
              <span className={styles.hidden}>{t('common.tools.account')}</span>
            </Link>
            <Link href="/account/wishlist/" className={styles.tool}>
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0112 7.3a4.3 4.3 0 017.5 2.5C19.5 15.4 12 20 12 20z" />
              </svg>
              <span className={styles.toolWord} aria-hidden="true">
                {t('common.tools.wishlist')}
              </span>
              <span className={styles.hidden}>{wished > 0 ? t('common.tools.wishlistCount', { count: wished }) : t('common.tools.wishlist')}</span>
              {wished > 0 ? (
                <span className={styles.count} aria-hidden="true">
                  {wished}
                </span>
              ) : null}
            </Link>
            <Link href="/cart/" className={styles.tool}>
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M5.5 8h13l-1 12h-11z" />
                <path d="M9 8V6.5a3 3 0 016 0V8" />
              </svg>
              <span className={styles.toolWord} aria-hidden="true">
                {t('common.tools.cart')}
              </span>
              <span className={styles.hidden}>{count > 0 ? t('common.tools.cartCount', { count }) : t('common.tools.cart')}</span>
              {count > 0 ? (
                <span className={styles.count} aria-hidden="true">
                  {count}
                </span>
              ) : null}
            </Link>
          </div>
          <Menu label={t('common.nav.menu')}>
            <div className={styles.navBand}>
              <nav className={styles.nav} aria-label={t('common.nav.label')}>
                <Link href="/collections/all/" className={styles.navLink}>
                  {t('common.nav.shop')}
                </Link>
                {menu.items.map((item) => (
                  <NavItem key={item.id} item={item} />
                ))}
                <Link href="/about/" className={styles.navLink}>
                  {t('common.nav.about')}
                </Link>
                <Link href="/contact/" className={styles.navLink}>
                  {t('common.nav.contact')}
                </Link>
              </nav>
              <MarketPicker className={styles.marketMenu} />
            </div>
          </Menu>
        </div>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <div className={styles.columns}>
          <div className={styles.about}>
            <p className={styles.footerBrand}>
              <StoreLogo className={styles.footerLogo} />
            </p>
            {store.tagline ? <p className={styles.note}>{store.tagline}</p> : null}
            <p className={styles.note}>{store.description || t('common.footer.note')}</p>
            {store.contactEmail ? <p className={styles.contact}>{store.contactEmail}</p> : null}
            {store.contactPhone ? <p className={styles.contact}>{store.contactPhone}</p> : null}
            {store.social.length ? (
              <div className={styles.social}>
                {store.social.map((s) => (
                  <Link key={s.network} href={s.url} className={styles.footerLink}>
                    {s.network}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
          <div className={styles.links}>
            <h2 className={styles.heading}>{t('common.footer.shop')}</h2>
            <Link href="/collections/all/" className={styles.footerLink}>
              {t('common.footer.all')}
            </Link>
            {own.items.map((item) => (
              <Link key={item.id} href={item.href} className={styles.footerLink}>
                {item.label}
              </Link>
            ))}
            <Link href="/about/" className={styles.footerLink}>
              {t('common.nav.about')}
            </Link>
            <Link href="/account/" className={styles.footerLink}>
              {t('common.tools.account')}
            </Link>
            <Link href="/account/orders/" className={styles.footerLink}>
              {t('common.footer.orders')}
            </Link>
            <Link href="/cart/" className={styles.footerLink}>
              {t('common.tools.cart')}
            </Link>
          </div>
          <div className={styles.links}>
            <h2 className={styles.heading}>{t('common.footer.help')}</h2>
            <Link href="/contact/" className={styles.footerLink}>
              {t('common.nav.contact')}
            </Link>
            <Link href="/help/" className={styles.footerLink}>
              {t('common.footer.faq')}
            </Link>
            <Link href="/policies/shipping/" className={styles.footerLink}>
              {t('common.footer.shipping')}
            </Link>
            <Link href="/policies/returns/" className={styles.footerLink}>
              {t('common.footer.returns')}
            </Link>
          </div>
          <div className={styles.links}>
            <h2 className={styles.heading}>{t('common.footer.legal')}</h2>
            <Link href="/policies/terms/" className={styles.footerLink}>
              {t('common.footer.terms')}
            </Link>
            <Link href="/policies/privacy/" className={styles.footerLink}>
              {t('common.footer.privacy')}
            </Link>
            <Link href="/policies/legal/" className={styles.footerLink}>
              {t('common.footer.notice')}
            </Link>
          </div>
        </div>
        <div className={styles.base}>
          <p className={styles.copyright}>{t('common.footer.rights', { store: store.name })}</p>
          <ConsentSettingsButton t={t} className={styles.cookies} />
          <PoweredBy brand={poweredBy} t={t} className={styles.powered} />
        </div>
      </footer>
      {whatsapp ? (
        <Link href={whatsapp.url} className={styles.whatsapp}>
          <svg className={styles.whatsappIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 3a9 9 0 00-7.8 13.5L3 21l4.6-1.2A9 9 0 1012 3zm4.4 12.4c-.2.5-1.1 1-1.6 1-.4.1-.9.1-1.5-.1a13 13 0 01-1.4-.5 10.6 10.6 0 01-4-3.6 4.6 4.6 0 01-1-2.4c0-1.2.6-1.7.8-2 .2-.2.5-.3.6-.3h.5c.1 0 .4 0 .6.4l.8 1.9c.1.1.1.3 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.7 1.2 1.6 1.9 1 .9 1.9 1.2 2.2 1.3.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.8.9c.3.1.4.2.5.3.1.2.1.7-.1 1.3z" />
          </svg>
          <span className={styles.hidden}>{t('common.footer.whatsapp')}</span>
        </Link>
      ) : null}
      <ConsentBanner t={t} className={styles.consent} />
    </div>
  )
}
