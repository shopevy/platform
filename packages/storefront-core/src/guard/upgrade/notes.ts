import { z } from 'zod'
import { isThemePath } from '../files.js'

// Core's structured release notes (storefront ARCHITECTURE §7.1): what each release changed for themes, and the codemods
// the upgrade bot applies to every store's theme on its way to that release.

const semver = z.string().regex(/^\d+\.\d+\.\d+(-dev\.\d+)?$/)
const themePath = z.string().refine(isThemePath, 'a codemod names only theme paths')
// `*` is one path segment's characters, `**` any number of whole segments.
const glob = z.string().regex(/^[A-Za-z0-9_.*/-]{1,200}$/)

export const codemodSchema = z.discriminatedUnion('kind', [
  /** Every occurrence of `find`, literally, in the theme files `paths` match, skipping a file that already holds `unless`. */
  z.strictObject({
    kind: z.literal('replace'),
    paths: z.array(glob).min(1).max(20),
    find: z.string().min(1).max(2000),
    replace: z.string().max(2000),
    unless: z.string().min(1).max(200).optional(),
    /** Only in a theme whose file at `path` holds this text. */
    onlyIf: z.strictObject({ path: themePath, holds: z.string().min(1).max(200) }).optional(),
  }),
  /** A theme file moved; nothing happens when `from` is missing or `to` is taken. */
  z.strictObject({ kind: z.literal('rename'), from: themePath, to: themePath }),
])
export type Codemod = z.infer<typeof codemodSchema>

export const upgradeNoteSchema = z.strictObject({
  version: semver,
  kind: z.enum(['major', 'minor', 'patch']),
  /** A security fix reaches every store, with the baseline theme for one that can't take it (ARCHITECTURE §7). */
  security: z.boolean(),
  /** What a theme has to change, in plain words: the migration agent's instructions. */
  notes: z.string().min(1).max(8000),
  codemods: z.array(codemodSchema).max(100),
})
export type UpgradeNote = z.infer<typeof upgradeNoteSchema>

/**
 * One entry per release that changes anything for themes, added by its release card (docs/code/ARCHITECTURE.md §5
 * "Releases"); a release with no entry needs no codemod.
 */
export const coreUpgradeNotes: readonly UpgradeNote[] = [
  // #2037: a major, since a store's checkout looks different.
  {
    version: '6.0.0',
    kind: 'major',
    security: false,
    notes: [
      "Checkout offers a signed-in shopper their saved address. Wrap the delivery address step's form in <SavedAddressChoice checkout={c} submit={<SubmitButton>…}> and give the form as its child, a function of the address it starts from: {(start) => …addressDraft(start, c.countries[0] ?? '')…}, in place of cart.shippingAddress. Keep the 'Save this address to my account' box inside that form. Its classes are className, choicesClassName, choiceClassName, textClassName, nameClassName, addressClassName and differentClassName; its words are core's. The codemods do this where the step still has the shipped markup.",
      "useCheckout's `countries` starts with the countries of the market the shopper is in, else the primary market's, so a form that starts at countries[0] starts there. It is core's, so no theme changes.",
    ].join('\n'),
    codemods: [
      { kind: 'replace', paths: ['src/theme/components/interactive/CheckoutView.tsx'], find: '      const draft = address ?? addressDraft(cart.shippingAddress, c.countries[0] ?? \'\')\n      return (\n        <Form className={styles.form} onSubmit={() => void c.saveAddress(draft, keepAddress).then(setAddressErrors)}>\n          <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} phoneClassName={styles.phone} />\n          {c.canKeepAddress && (\n            <Checkbox checked={keepAddress} onChange={setKeepAddress} className={accountStyles.check}>\n              {t(\'shop.checkout.keepAddress\')}\n            </Checkbox>\n          )}\n          <SubmitButton className={shop.primary} disabled={c.busy}>\n            {t(\'shop.checkout.continue\')}\n          </SubmitButton>\n        </Form>\n      )\n', replace: '      return (\n        <SavedAddressChoice checkout={c} submit={<SubmitButton className={shop.primary} disabled={c.busy}>{t(\'shop.checkout.continue\')}</SubmitButton>} className={styles.form} choicesClassName={styles.choices} choiceClassName={clsx(styles.choiceBase, styles.chosen)} textClassName={styles.choiceText} nameClassName={styles.choiceName} addressClassName={styles.choiceNote} differentClassName={styles.change}>\n          {(start) => {\n            const draft = address ?? addressDraft(start, c.countries[0] ?? \'\')\n            return (\n              <Form className={styles.form} onSubmit={() => void c.saveAddress(draft, keepAddress).then(setAddressErrors)}>\n                <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} phoneClassName={styles.phone} />\n                {c.canKeepAddress && (\n                  <Checkbox checked={keepAddress} onChange={setKeepAddress} className={accountStyles.check}>\n                    {t(\'shop.checkout.keepAddress\')}\n                  </Checkbox>\n                )}\n                <SubmitButton className={shop.primary} disabled={c.busy}>\n                  {t(\'shop.checkout.continue\')}\n                </SubmitButton>\n              </Form>\n            )\n          }}\n        </SavedAddressChoice>\n      )\n', onlyIf: { path: 'src/theme/components/interactive/CheckoutView.tsx', holds: 'clsx(styles.choiceBase, styles.chosen)' } },
      { kind: 'replace', paths: ['src/theme/components/interactive/CheckoutView.tsx'], find: '      const draft = address ?? addressDraft(cart.shippingAddress, c.countries[0] ?? \'\')\n      return (\n        <Form className={styles.form} onSubmit={() => void c.saveAddress(draft, keepAddress).then(setAddressErrors)}>\n          <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} phoneClassName={styles.phone} />\n          {c.canKeepAddress && (\n            <Checkbox checked={keepAddress} onChange={setKeepAddress} className={accountStyles.check}>\n              {t(\'shop.checkout.keepAddress\')}\n            </Checkbox>\n          )}\n          <SubmitButton className={shop.primary} disabled={c.busy}>\n            {t(\'shop.checkout.continue\')}\n          </SubmitButton>\n        </Form>\n      )\n', replace: '      return (\n        <SavedAddressChoice checkout={c} submit={<SubmitButton className={shop.primary} disabled={c.busy}>{t(\'shop.checkout.continue\')}</SubmitButton>} className={styles.form} choicesClassName={styles.choices} choiceClassName={cx(styles.choice, styles.chosen)} textClassName={styles.choiceText} nameClassName={styles.choiceName} addressClassName={styles.choiceNote} differentClassName={styles.change}>\n          {(start) => {\n            const draft = address ?? addressDraft(start, c.countries[0] ?? \'\')\n            return (\n              <Form className={styles.form} onSubmit={() => void c.saveAddress(draft, keepAddress).then(setAddressErrors)}>\n                <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} phoneClassName={styles.phone} />\n                {c.canKeepAddress && (\n                  <Checkbox checked={keepAddress} onChange={setKeepAddress} className={accountStyles.check}>\n                    {t(\'shop.checkout.keepAddress\')}\n                  </Checkbox>\n                )}\n                <SubmitButton className={shop.primary} disabled={c.busy}>\n                  {t(\'shop.checkout.continue\')}\n                </SubmitButton>\n              </Form>\n            )\n          }}\n        </SavedAddressChoice>\n      )\n', onlyIf: { path: 'src/theme/components/interactive/CheckoutView.tsx', holds: 'cx(styles.choice, styles.chosen)' } },
      { kind: 'replace', paths: ['src/theme/components/interactive/CheckoutView.tsx'], find: '      const draft = address ?? addressDraft(cart.shippingAddress, c.countries[0] ?? \'\')\n      return (\n        <Form className={styles.form} onSubmit={() => void c.saveAddress(draft).then(setAddressErrors)}>\n          <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} />\n          <SubmitButton className={shop.primary} disabled={c.busy}>\n            {t(\'shop.checkout.continue\')}\n          </SubmitButton>\n        </Form>\n      )\n', replace: '      return (\n        <SavedAddressChoice checkout={c} submit={<SubmitButton className={shop.primary} disabled={c.busy}>{t(\'shop.checkout.continue\')}</SubmitButton>} className={styles.form} choicesClassName={styles.choices} choiceClassName={clsx(styles.choice, styles.chosen)} textClassName={styles.choiceText} nameClassName={styles.choiceName} addressClassName={styles.choiceNote} differentClassName={styles.change}>\n          {(start) => {\n            const draft = address ?? addressDraft(start, c.countries[0] ?? \'\')\n            return (\n              <Form className={styles.form} onSubmit={() => void c.saveAddress(draft).then(setAddressErrors)}>\n                <AddressFields value={draft} onChange={setAddress} countries={c.countries} errors={addressErrors} t={t} locale={locale} className={styles.fields} fieldClassName={styles.field} />\n                <SubmitButton className={shop.primary} disabled={c.busy}>\n                  {t(\'shop.checkout.continue\')}\n                </SubmitButton>\n              </Form>\n            )\n          }}\n        </SavedAddressChoice>\n      )\n', onlyIf: { path: 'src/theme/components/interactive/CheckoutView.tsx', holds: 'clsx(styles.choice, styles.chosen)' } },
      { kind: 'replace', paths: ['src/theme/components/interactive/CheckoutView.tsx'], find: 'SubmitButton, TextField, addressDraft', replace: 'SavedAddressChoice, SubmitButton, TextField, addressDraft', unless: 'SavedAddressChoice,', onlyIf: { path: 'src/theme/components/interactive/CheckoutView.tsx', holds: '<SavedAddressChoice' } },
    ],
  },
  // #1990: its own entry, so it can ship before 6.0.0's major.
  {
    version: '5.1.0',
    kind: 'minor',
    security: false,
    notes: [
      "A product the shopper's market doesn't sell can't be added from its page: `useProduct().soldHere` is false, and `stock` and `version.stock` say `inStock: false`, so a theme that disables Add to cart and Buy now for a sold-out version needs no change there.",
      'The stock line then says "Not available in your country". The codemods add it to a product page that still has the shipped line, and the `shop.product.notSoldHere` word to each language\'s `shop.json` in English: a store in another language words it in its own. A theme with its own line shows that word when `page.soldHere` is false, before any other.',
      'The sealed "Powered by Shopevy" line links to https://www.shopevy.com/in/ in a new tab, looking as before (underlined on hover). It is sealed, so no theme changes.',
    ].join('\n'),
    codemods: [
      { kind: 'replace', paths: ['src/theme/pages/ProductPage.tsx'], find: "{firstMissing || typeof page.stock?.available === 'number' ? (", replace: "{!page.soldHere || firstMissing || typeof page.stock?.available === 'number' ? (" },
      { kind: 'replace', paths: ['src/theme/pages/ProductPage.tsx'], find: "{firstMissing ? t('shop.product.choose', { option: firstMissing.name }) : page.stock?.inStock ?", replace: "{!page.soldHere ? t('shop.product.notSoldHere') : firstMissing ? t('shop.product.choose', { option: firstMissing.name }) : page.stock?.inStock ?" },
      { kind: 'replace', paths: ['content/*/shop.json'], find: '    "inStock": ', replace: '    "notSoldHere": "Not available in your country",\n    "inStock": ', unless: '"notSoldHere": "Not available in your country"' },
    ],
  },
  // #2032: 5.0.0 ships #2030's one search box, with 4.3.0's and 4.2.0's entries below, neither published alone. A major, since a store's look changes.
  {
    version: '5.0.0',
    kind: 'major',
    security: false,
    notes: [
      "The Search page has no search box of its own: the header's box is the only one, and keeps the searched words there (an empty `value` shows them). The codemods take the page's box out where it still has the shipped markup and the header has a SearchField. A header without one keeps the page's box, which is then the store's only search.",
      "Search suggestions start from the first letter. It is core's, so no theme changes.",
    ].join('\n'),
    codemods: [
      { kind: 'replace', paths: ['src/theme/pages/SearchPage.tsx'], find: '        <SearchField label={t(\'shop.search.label\')} placeholder={t(\'shop.search.placeholder\')} button={t(\'shop.search.button\')} value={search.query} onSearch={search.setQuery} suggest={4} className={styles.search} />\n', replace: '', onlyIf: { path: 'src/theme/components/Layout.tsx', holds: '<SearchField' } },
      { kind: 'replace', paths: ['src/theme/pages/SearchPage.tsx'], find: '        <SearchField label={t(\'shop.search.label\')} placeholder={t(\'shop.search.placeholder\')} button={t(\'shop.search.button\')} value={search.query} onSearch={search.setQuery} className={styles.search} />\n', replace: '', onlyIf: { path: 'src/theme/components/Layout.tsx', holds: '<SearchField' } },
      { kind: 'replace', paths: ['src/theme/pages/SearchPage.tsx'], find: 'Link, SearchField, useCollections', replace: 'Link, useCollections', unless: '<SearchField' },
    ],
  },
  // #2028: the sign-in pages' skeleton. Never published alone; ships in 5.0.0 (#2032).
  {
    version: '4.3.0',
    kind: 'minor',
    security: false,
    notes: [
      'The sign-in, create-account and reset-password pages draw a skeleton of their fields and button while the store\'s sign-in ways load (`useSignIn().waysKnown` is false), in place of a heading over a blank page. The form is still drawn once, from the store\'s setting.',
      'No theme has to change. The codemod adds it to a sign-in view that still has the shipped markup; a theme with its own view can draw `skeletonShort` and `skeletonButton` blocks there itself.',
      "Under a market's own path (/uk) those pages ask for the sign-in ways together with the market's settings, so the form comes sooner. It is core's, so no theme changes.",
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/SignInView.tsx'],
        find: '      <section className={styles.auth} aria-busy="true">\n        <h1 className={styles.title}>{title}</h1>\n      </section>',
        replace: '      <section className={styles.auth} aria-busy="true">\n        <h1 className={styles.title}>{title}</h1>\n        <div className={styles.form}>\n          {(purpose === \'register\' ? [0, 1, 2] : purpose === \'signIn\' ? [0, 1] : [0]).map((i) => (\n            <div key={i} className={styles.field}>\n              <span className={shop.skeletonShort} />\n              <span className={shop.skeletonButton} />\n            </div>\n          ))}\n          <span className={shop.skeletonButton} />\n        </div>\n      </section>',
      },
    ],
  },
  // #2026: #2022's market dropdown with its codemods, #2024's remembered market, #2012's Shiprocket Checkout and a useLoadOnScroll fix. Never published alone; ships in 5.0.0 (#2032).
  {
    version: '4.2.0',
    kind: 'minor',
    security: false,
    notes: [
      "The home page offers a market dropdown, `<MarketPicker className>`, once the store sells in two or more markets with an address of their own; it draws nothing anywhere else. The codemods place it in a header that still has the shipped markup: first in the header's tools from 1024px wide (its name shown from 1280px), and after the navigation in the menu below that, with their `market` and `marketMenu` styles.",
      'A header of its own places it by hand: import MarketPicker from @shopevy/storefront-core/theme and put it where shoppers look for it, styling its `button`, `ul` and `a`. A theme without it keeps working.',
      "The market a shopper picks there is remembered, and the shop's main address opens it, or else their own country's market, from then on (#2024). It is core's and the edge's, so no theme changes.",
      'Shiprocket Checkout (#2012) needs no theme change. A theme that draws its own cart or checkout can place `<FastrrButton>` beside its Checkout button; it draws nothing where the store does not offer it.',
      'useLoadOnScroll no longer stops at the second page of a list. No theme has to change.',
    ].join('\n'),
    codemods: [
      { kind: 'replace', paths: ['src/theme/components/Layout.tsx'], find: "PoweredBy, PreviewBanner, ", replace: "MarketPicker, PoweredBy, PreviewBanner, ", unless: "MarketPicker, " },
      { kind: 'replace', paths: ['src/theme/components/Layout.tsx'], find: "<div className={styles.tools}>\n", replace: "<div className={styles.tools}>\n            <MarketPicker className={styles.market} />\n", unless: "{styles.market}" },
      { kind: 'replace', paths: ['src/theme/components/Layout.tsx'], find: "            </nav>\n          </Menu>", replace: "            </nav>\n            <MarketPicker className={styles.marketMenu} />\n          </Menu>", unless: "{styles.marketMenu}" },
      { kind: 'replace', paths: ['src/theme/components/Layout.tsx'], find: "              </nav>\n            </div>\n          </Menu>", replace: "              </nav>\n              <MarketPicker className={styles.marketMenu} />\n            </div>\n          </Menu>", unless: "{styles.marketMenu}" },
      { kind: 'replace', paths: ['src/theme/components/Layout.tsx'], find: "              </nav>\n            </Menu>", replace: "              </nav>\n              <MarketPicker className={styles.marketMenu} />\n            </Menu>", unless: "{styles.marketMenu}" },
      { kind: 'replace', paths: ['src/theme/components/styles/layout.tsx'], find: "\n  nav: clsx(", replace: "\n  market: clsx('relative hidden text-[14px] min-[1024px]:block [&_button]:flex [&_button]:min-h-11 [&_button]:cursor-pointer [&_button]:items-center [&_button]:gap-x-1.5 [&_button]:rounded-[8px] [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 min-[1280px]:[&_button]:px-2 [&_button]:py-0 [&_button]:text-inherit [&_button]:[font-family:inherit] [&_button]:[font-size:inherit] [&_button:focus-visible]:[outline:2px_solid_currentcolor] [&_span]:hidden [&_span]:max-w-30 [&_span]:truncate min-[1280px]:[&_span]:block [&_svg]:shrink-0 [&_svg:last-child]:hidden min-[1280px]:[&_svg:last-child]:block [&_ul]:absolute [&_ul]:top-[calc(100%_+_6px)] [&_ul]:right-0 [&_ul]:z-30 [&_ul]:m-0 [&_ul]:max-h-80 [&_ul]:w-max [&_ul]:min-w-45 [&_ul]:max-w-70 [&_ul]:list-none [&_ul]:overflow-y-auto [&_ul]:rounded-[8px] [&_ul]:border [&_ul]:border-line [&_ul]:bg-surface [&_ul]:p-1.5 [&_ul]:text-ink [&_a]:flex [&_a]:min-h-11 [&_a]:items-center [&_a]:rounded-[6px] [&_a]:px-3 [&_a]:text-inherit [&_a]:no-underline [&_a]:wrap-anywhere [&_a:hover]:bg-soft [&_a[aria-current]]:font-bold [&_a:focus-visible]:[outline:2px_solid_currentcolor] [&_a:focus-visible]:outline-offset-[-2px]'),\n  nav: clsx(", unless: "  market: clsx(" },
      { kind: 'replace', paths: ['src/theme/components/styles/layout.tsx'], find: "\n  nav: clsx(", replace: "\n  marketMenu: clsx('text-[15px] min-[1024px]:hidden [&_button]:flex [&_button]:min-h-11 [&_button]:w-full [&_button]:cursor-pointer [&_button]:items-center [&_button]:gap-x-2 [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:py-0 [&_button]:text-inherit [&_button]:[font-family:inherit] [&_button]:[font-size:inherit] [&_button:focus-visible]:[outline:2px_solid_currentcolor] [&_span]:truncate [&_svg]:shrink-0 [&_ul]:m-0 [&_ul]:list-none [&_ul]:py-0 [&_ul]:pr-0 [&_ul]:pl-4 [&_a]:flex [&_a]:min-h-11 [&_a]:items-center [&_a]:px-3 [&_a]:text-inherit [&_a]:no-underline [&_a]:wrap-anywhere [&_a[aria-current]]:font-bold [&_a:focus-visible]:[outline:2px_solid_currentcolor] [&_a:focus-visible]:outline-offset-[-2px]'),\n  nav: clsx(", unless: "  marketMenu: clsx(" },
      { kind: 'replace', paths: ['src/theme/styles/layout.module.css'], find: "\n.tools {", replace: "\n.market {\n  position: relative;\n  display: none;\n  font-size: 14px;\n}\n\n.marketMenu {\n  display: block;\n  font-size: 15px;\n}\n\n.market button,\n.marketMenu button {\n  display: flex;\n  min-height: 44px;\n  align-items: center;\n  gap: 8px;\n  padding: 0 8px;\n  border: 0;\n  background: transparent;\n  color: inherit;\n  font-family: inherit;\n  font-size: inherit;\n  cursor: pointer;\n}\n\n.market ul {\n  position: absolute;\n  z-index: 30;\n  top: calc(100% + 6px);\n  right: 0;\n  width: max-content;\n  min-width: 180px;\n  max-width: 280px;\n  margin: 0;\n  padding: 6px;\n  border: 1px solid var(--line);\n  border-radius: 8px;\n  background: var(--surface);\n  color: var(--ink);\n  list-style: none;\n}\n\n.marketMenu ul {\n  margin: 0;\n  padding: 0 0 0 16px;\n  list-style: none;\n}\n\n.market a,\n.marketMenu a {\n  display: flex;\n  min-height: 44px;\n  align-items: center;\n  padding: 0 12px;\n  color: inherit;\n  text-decoration: none;\n}\n\n.market a[aria-current],\n.marketMenu a[aria-current] {\n  font-weight: 700;\n}\n\n.market span,\n.market svg:last-child {\n  display: none;\n}\n\n@media (min-width: 1024px) {\n  .market {\n    display: block;\n  }\n\n  .marketMenu {\n    display: none;\n  }\n}\n\n@media (min-width: 1280px) {\n  .market span,\n  .market svg:last-child {\n    display: block;\n  }\n}\n\n.tools {", unless: ".marketMenu" },
    ],
  },
  // #2113: 4.1.2 ships #2115's link on the sealed "Powered by Shopevy" line, from `main`.
  {
    version: '4.1.2',
    kind: 'patch',
    security: false,
    notes: 'The sealed "Powered by Shopevy" line links to https://www.shopevy.com/in/ in a new tab, looking as before (underlined on hover). It is sealed, so no theme changes.',
    codemods: [],
  },
  // #2049: 4.1.1 ships #2041's stored picture sizes, #2012's Shiprocket Checkout and a useLoadOnScroll fix, from `main`.
  {
    version: '4.1.1',
    kind: 'patch',
    security: false,
    notes: [
      'A catalogue picture loads at a size stored when the store was published, then through Cloudflare, then as the original (#2041). `<Image>` does it, so no theme changes.',
      'Shiprocket Checkout (#2012) needs no theme change. A theme that draws its own cart or checkout can place `<FastrrButton>` beside its Checkout button; it draws nothing where the store does not offer it.',
      'useLoadOnScroll no longer stops at the second page of a list. No theme has to change.',
    ].join('\n'),
    codemods: [],
  },
  // #2003: 4.1.0 ships #1953's market paths, #1993's Shopevy mark and #1996's new package name with its import codemod.
  {
    version: '4.1.0',
    kind: 'minor',
    security: false,
    notes: [
      'Core is published as @shopevy/storefront-core (#1996). The codemod renames every import of @dripfunnel/storefront-core/theme; the old name still builds as the same module until then.',
      "A market's own path (/uk) opens the shop in that market (#1953). No theme has to change: Link, navigate() and the sealed breadcrumbs keep the path, and useLocation() reads the page's path without it.",
      'The sealed "Powered by" line shows the Shopevy mark (#1993). It is sealed, so no theme changes.',
    ].join('\n'),
    codemods: [{ kind: 'replace', paths: ['src/theme/**/*.tsx', 'src/theme/**/*.ts'], find: '@dripfunnel/storefront-core/theme', replace: '@shopevy/storefront-core/theme' }],
  },
  // #1919: 4.0.0 ships #1903's customisation questions, with #1917's invoice codemods and #1914's cart codemods again.
  {
    version: '4.0.0',
    kind: 'major',
    security: false,
    notes: [
      'A product\'s customisation questions sit under one "Customisation" heading when they are more than one plain list of options and a message (#1903). Core draws the modal and the product page\'s block, so no bundled theme has to change: they place `<LineAnswers>` with a class and style none of its inner elements, and word none of the removed keys.',
      "`<LineAnswers>` draws each answer as plain blocks under its question rather than a `<dl>`. A theme that styles `dl`, `dt` or `dd` inside `[data-df-line-answers]` styles its `div` rows instead: each row is a `div` holding the question's `div`, then the answer's.",
      "`customise.clear`, `customise.clearNamed`, `customise.countWithExtra` and `customise.refused.ONE_LINE_PER_VERSION` are gone; a store whose content words them can drop them. `customise.select` is the pick-one dropdown's first entry.",
      "On the product page, `AddToCart` and `BuyNow` no longer call `onDone(false)` when the block refused the add, so a theme's own \"couldn't add\" line under the button stops showing for it.",
      "The cart takes other choices for a version it holds as a line of their own, so a theme keys cart lines by `lineId` (every bundled theme does).",
      "The order page offers the shopper's GST/VAT invoice as a download once it is issued (`useOrder().order.invoice`, #1864). The codemods add the link before Keep shopping in an order view that still has the shipped actions, and the `shop.order.invoice` word to each language's `shop.json` in English (\"Download GST/VAT invoice {number}\"), so the validator finds the key: a store in another language words it in its own. A `shop.json` holding any `\"invoice\"` key is left alone, so a moved one is never doubled; if that key isn't `shop.order.invoice`, add the word after `shop.order.download`; a theme that rewrote its order page shows `order.invoice` as a link to `order.invoice.url` itself.",
      'The #1914 cart codemods of 3.0.0 run again, for a store already on 3.x whose cart view still names its lines by version.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/OrderView.tsx'],
        find: "          <div className={styles.actions}>\n            <Link href=\"/\" className={shop.secondary}>\n              {t('shop.order.keepShopping')}",
        replace:
          "          <div className={styles.actions}>\n            {order.invoice ? (\n              <Link href={order.invoice.url} className={shop.secondary}>\n                {t('shop.order.invoice', { number: order.invoice.number })}\n              </Link>\n            ) : null}\n            <Link href=\"/\" className={shop.secondary}>\n              {t('shop.order.keepShopping')}",
        unless: 'order.invoice',
      },
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '{name}",\n    "downloadLeft": ',
        replace: '{name}",\n    "invoice": "Download GST/VAT invoice {number}",\n    "downloadLeft": ',
        unless: '"invoice": "',
      },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'key={line.versionId}', replace: 'key={line.lineId ?? line.versionId}' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.setQuantity(line.versionId, line.quantity - 1)', replace: 'page.setQuantity(line.versionId, line.quantity - 1, line.lineId)' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.setQuantity(line.versionId, line.quantity + 1)', replace: 'page.setQuantity(line.versionId, line.quantity + 1, line.lineId)' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.remove(line.versionId)', replace: 'page.remove(line.versionId, line.lineId)' },
    ],
  },
  // #1897: 3.5.0 adds what a theme may show and lets older themes upgrade; #1883's and #1890's codemods sit in 3.0.0 and 2.0.0.
  {
    version: '3.5.0',
    kind: 'minor',
    security: false,
    notes: [
      'No theme has to change, and there are no codemods. Everything below is new and a theme shows it only if it chooses to.',
      "Core's customisation modal is redesigned (#1827) and stays sealed: it needs nothing from the theme. A customisable product's options carry a price and a photo, and a product set up with the store portal's Customisation takes a message. When the merchant chooses \"On the product page\", `AddToCart` draws the options above itself and `useProduct` gives `customiseDisplay` (`MODAL` or `PRODUCT_PAGE`).",
      "The validator no longer reads what isn't wording as a price, stock or rating claim (#1884): class strings, a `<ThemeImage src>` naming one of the theme's images, and a `.replace()` replacement's `$1`. A theme that passed before still passes.",
      'Themes from core 0.13.0 and 0.14.0 now upgrade through the 3.0.0 codemods (#1883), a product page from core 0.2.0 gets its `SizeChart` import (#1897), and a `theme.css` whose last token was changed gets the 2.0.0 shimmer token (#1890).',
    ].join('\n'),
    codemods: [],
  },
  // #1871: 3.4.0 adds what a theme may show, and nothing it has to change.
  {
    version: '3.4.0',
    kind: 'minor',
    security: false,
    notes: [
      'No theme has to change, and there are no codemods. Everything below is new and a theme shows it only if it chooses to.',
      "A saved address can carry a label (#1801): `SavedAddress.label` is `{ kind: 'home' | 'work' | 'other', name }` or null, and `useAccount().saveAddress` takes an optional `label`.",
      "Core's baseline checkout names the provider on its Razorpay and Cashfree options (#1850). A theme's own checkout keeps its labels until its content gains `shop.checkout.methods.razorpay` and `shop.checkout.methods.cashfree`.",
      "`useOrder().order.cardPayment` carries the provider and the payment's transaction id for a captured Razorpay or Cashfree payment (#1858); a theme's own order page may show it under Payment.",
      "`useOrder().order.invoice` is the shopper's GST/VAT invoice (`{ number, url }`, null until issued), which a theme may offer as a download; `useCheckout()` takes an optional business name and GSTIN for India stores (`businessAllowed`, `saveContact({ business })`) (#1864).",
      'The build now accepts a `lucide-react` icon held in a variable (`const steps = [{ icon: Truck }]`, then `<Icon />`) and the fonts `theme.css` lists in `--google-fonts` (#1869).',
    ].join('\n'),
    codemods: [],
  },
  // #1695: 3.0.0 ships #1615's address map, with #1570's and #1566's codemods.
  {
    version: '3.0.0',
    kind: 'major',
    security: false,
    notes: [
      'The address form (checkout and My addresses) shows its map with the form, above the fields, when the store has a map key (#1615): the "Pin on map" button and its dialog are gone, and a search box above the map lists matching places. Core draws the form and its words, so no theme file has to change and there are no codemods for it. A theme that styled the old button or its dialog (`.field > button`, `[role=dialog]`) finds those rules matching nothing; the map draws in core\'s own look.',
      'Every list on the live site loads its next page by itself (#1570): the starting themes\' Account › Orders and Blog, which asked for a "Load more" click, now load as the end of the list nears the screen, as their product grids already did (#1385), and an older store\'s product grid does the same.',
      'No theme has to change, and core\'s API is unchanged: the new views call `useLoadOnScroll` with the lists\' own `loadMore`, `more`, `loadingMore` and `loadMoreFailed` (`useOrders()` and `useBlog()`). To match in a theme of your own, call it from a component that is always on screen with the list (a component that returns early while loading never attaches its observer), put the returned ref on an element after the list, draw a "Loading more…" line while `loadingMore`, a message with a Try again button while `loadMoreFailed`, and nothing at the end; announce the number shown with a polite `role="status"` line, and remove the Load more button.',
      'The codemods rewrite the Orders and Blog views of a Baseline, Classic or category theme that still has the shipped markup, add `loadingMore` and `loadingSpinner` to its shop styles and the new words (`shop.orders.loadingMore`, `shop.orders.showing`, `pages.blog.loadingMore`, `pages.blog.showing`) to its content, and turn the "Load more" button of a product grid from before core 0.12.0 into the scroll-loading one (`MoreOnScroll`). A theme that changed those views is not rewritten whole: the migration agent applies the steps above to what the codemods did not.',
      'The link under the code box on Create an account, Sign in and Forgot password follows the store\'s sign-in setting (#1566): "Use another email" for email only, "Use another number" for a mobile number only, "Use another email or number" for both. The codemods change that link in a Baseline, Classic or category theme that still has the shipped sign-in view, and add `shop.account.anotherEmail` (with `shop.account.anotherNumber` for a theme from core 0.14.0 or older) to its English words; a theme in another language adds the keys in each language itself, since the validator refuses a missing key.',
      'A cart line names itself by its id when its quantity changes or it is removed (#1641, codemods since #1914): `setQuantity(versionId, quantity, lineId)` and `remove(versionId, lineId)`, its row keyed by `line.lineId ?? line.versionId`, so two lines of one product with other answers are told apart. The codemods change a cart view that still has the shipped calls; a theme that rewrote its cart view passes `line.lineId` the same way itself.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/AccountView.tsx'],
        find: 'useAccount, useOrders, useStorefront, type AccountPage, type AddressField, type FieldProblem, type SavedAddress }',
        replace: 'useAccount, useLoadOnScroll, useOrders, useStorefront, type AccountPage, type AddressField, type FieldProblem, type OrdersPage, type SavedAddress }',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/AccountView.tsx'],
        find: '/** D1\'s Orders: a row per order, newest first, each opening its page; Load more brings the next 20. */\nconst Orders = () => {',
        replace: '/** Infinite scroll: the next 20 orders load as the end of the list nears the screen; a page that didn\'t load offers a retry. */\nconst MoreOrders = ({ page }: { page: OrdersPage }) => {\n  const { t } = useStorefront()\n  const end = useLoadOnScroll({ fetchMore: page.loadMore, hasMore: page.more, loadingMore: page.loadingMore, moreFailed: page.loadMoreFailed })\n  return (\n    <div ref={end} className={shop.more}>\n      <p className={shop.srOnly} role="status">\n        {t(\'shop.orders.showing\', { count: page.orders.length })}\n      </p>\n      {page.loadingMore ? (\n        <p className={shop.loadingMore} role="status">\n          <span className={shop.loadingSpinner} aria-hidden="true" />\n          {t(\'shop.orders.loadingMore\')}\n        </p>\n      ) : null}\n      {page.loadMoreFailed ? (\n        <>\n          <p className={styles.alert} role="alert">\n            {t(\'shop.orders.loadMoreFailed\')}\n          </p>\n          <button type="button" className={shop.secondary} onClick={() => void page.loadMore()}>\n            {t(\'shop.listing.retry\')}\n          </button>\n        </>\n      ) : null}\n    </div>\n  )\n}\n\n/** D1\'s Orders: a row per order, newest first, each opening its page; the next 20 load as the end of the list nears the screen. */\nconst Orders = () => {',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/AccountView.tsx'],
        find: '      {page.loadMoreFailed ? (\n        <p className={styles.alert} role="alert">\n          {t(\'shop.orders.loadMoreFailed\')}\n        </p>\n      ) : null}\n      {page.more ? (\n        <button type="button" className={shop.secondary} disabled={page.loadingMore} aria-busy={page.loadingMore} onClick={() => void page.loadMore()}>\n          {t(\'shop.orders.loadMore\')}\n        </button>\n      ) : null}\n',
        replace: '      <MoreOrders page={page} />\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/BlogView.tsx'],
        find: 'import { Image, Link, useBlog, useStorefront }',
        replace: 'import { Image, Link, useBlog, useLoadOnScroll, useStorefront }',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/BlogView.tsx'],
        find: '  const blog = useBlog()\n  return (\n',
        replace: '  const blog = useBlog()\n  const end = useLoadOnScroll({ fetchMore: blog.loadMore, hasMore: blog.more, loadingMore: blog.loadingMore, moreFailed: blog.loadMoreFailed })\n  return (\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/BlogView.tsx'],
        find: '      {blog.loadMoreFailed ? (\n        <p className={shop.lead} role="alert">\n          {t(\'pages.blog.olderFailed\')}\n        </p>\n      ) : null}\n      {blog.more ? (\n        <button type="button" className={shop.secondary} disabled={blog.loadingMore} onClick={() => void blog.loadMore()}>\n          {t(\'pages.blog.older\')}\n        </button>\n      ) : null}\n',
        replace: '      <div ref={end} className={shop.more}>\n        {blog.posts.length > 0 ? (\n          <p className={shop.srOnly} role="status">\n            {t(\'pages.blog.showing\', { count: blog.posts.length })}\n          </p>\n        ) : null}\n        {blog.loadingMore ? (\n          <p className={shop.loadingMore} role="status">\n            <span className={shop.loadingSpinner} aria-hidden="true" />\n            {t(\'pages.blog.loadingMore\')}\n          </p>\n        ) : null}\n        {blog.loadMoreFailed ? (\n          <>\n            <p className={shop.lead} role="alert">\n              {t(\'pages.blog.olderFailed\')}\n            </p>\n            <button type="button" className={shop.secondary} onClick={() => void blog.loadMore()}>\n              {t(\'shop.listing.retry\')}\n            </button>\n          </>\n        ) : null}\n      </div>\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  listingFiltered: clsx(\'grid gap-y-4 gap-x-4 grid-cols-[minmax(0,1fr)] min-[900px]:gap-y-8 min-[900px]:gap-x-8 min-[900px]:grid-cols-[220px_minmax(0,1fr)]\'),\n  more: clsx(\'pt-3 flex flex-col items-center gap-y-2 gap-x-2\'),\n',
        replace: '  listingFiltered: clsx(\'grid gap-y-4 gap-x-4 grid-cols-[minmax(0,1fr)] min-[900px]:gap-y-8 min-[900px]:gap-x-8 min-[900px]:grid-cols-[220px_minmax(0,1fr)]\'),\n  loadingMore: clsx(\'m-0 inline-flex items-center text-muted text-[14px]\'),\n  loadingSpinner: clsx(\'inline-block w-4 h-4 mr-2 border-2 border-current border-r-transparent rounded-full animate-spin motion-reduce:hidden\'),\n  more: clsx(\'pt-3 flex flex-col items-center gap-y-2 gap-x-2\'),\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/shop.module.css'],
        find: '@media (prefers-reduced-motion: reduce) {\n  .spinner {\n    display: none;\n  }\n}\n\n.noticeActions .primary,',
        replace: '@media (prefers-reduced-motion: reduce) {\n  .spinner {\n    display: none;\n  }\n}\n\n.loadingMore {\n  display: flex;\n  align-items: center;\n  margin: 0;\n  color: var(--muted);\n  font-size: 14px;\n}\n\n.loadingSpinner {\n  display: inline-block;\n  width: 16px;\n  height: 16px;\n  margin-right: 8px;\n  border: 2px solid currentColor;\n  border-right-color: transparent;\n  border-radius: 50%;\n  animation: spin 0.8s linear infinite;\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .loadingSpinner {\n    display: none;\n  }\n}\n\n.noticeActions .primary,',
      },
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '    "loadMoreFailed": "We couldn\'t load more orders. Try again."\n  }',
        replace: '    "loadMoreFailed": "We couldn\'t load more orders. Try again.",\n    "loadingMore": "Loading more orders…",\n    "showing": "{count, plural, one {Showing # order} other {Showing # orders}}"\n  }',
      },
      {
        kind: 'replace',
        paths: ['content/*/pages.json'],
        find: '    "olderFailed": "We couldn\'t load older posts. Try again."\n  }',
        replace: '    "olderFailed": "We couldn\'t load older posts. Try again.",\n    "loadingMore": "Loading more posts…",\n    "showing": "{count, plural, one {Showing # post} other {Showing # posts}}"\n  }',
      },
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '    "more": "Load more",\n    "moreFailed": "More products didn\'t load. Try again."',
        // "more" stays: a theme with its own Load more button still reads it (#1883).
        replace: '    "more": "Load more",\n    "loadingMore": "Loading more products…",\n    "moreFailed": "More products didn\'t load. Try again."',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/Filters.tsx'],
        find: 'Select, useStorefront,',
        replace: 'Select, useLoadOnScroll, useStorefront,',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/Filters.tsx'],
        find: '/** "Load more" through fetchMore, and the retry when the next page didn\'t load. */\nexport const LoadMore = ({ listing }: { listing: Listing }) => {\n  const { t } = useStorefront()\n  if (!listing.hasMore) return null\n  return (\n    <div className={styles.more}>\n      {listing.moreFailed ? (\n        <p className={styles.muted} role="alert">\n          {t(\'shop.listing.moreFailed\')}\n        </p>\n      ) : null}\n      <button type="button" className={styles.secondary} disabled={listing.loadingMore} onClick={listing.fetchMore}>\n        {t(\'shop.listing.more\')}\n      </button>\n    </div>\n  )\n}\n',
        replace: '/** Infinite scroll: the next page loads as the end of the grid nears the screen, and a page that didn\'t load offers a retry. */\nexport const MoreOnScroll = ({ listing }: { listing: Listing }) => {\n  const { t } = useStorefront()\n  const end = useLoadOnScroll(listing)\n  return (\n    <div ref={end} className={styles.more}>\n      {listing.loadingMore ? (\n        <p className={styles.muted} role="status">\n          {t(\'shop.listing.loadingMore\')}\n        </p>\n      ) : null}\n      {listing.moreFailed ? (\n        <>\n          <p className={styles.muted} role="alert">\n            {t(\'shop.listing.moreFailed\')}\n          </p>\n          <button type="button" className={styles.secondary} onClick={listing.fetchMore}>\n            {t(\'shop.listing.retry\')}\n          </button>\n        </>\n      ) : null}\n    </div>\n  )\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ListingResults.tsx'],
        find: 'ListingBar, LoadMore',
        replace: 'ListingBar, MoreOnScroll',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ListingResults.tsx'],
        find: '<LoadMore listing={listing} />',
        replace: '<MoreOnScroll listing={listing} />',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/SignInView.tsx'],
        find: "{t('shop.account.another')}",
        replace: "{t(s.ways.phone === s.ways.email ? 'shop.account.another' : s.ways.email ? 'shop.account.anotherEmail' : 'shop.account.anotherNumber')}",
      },
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '    "another": "Use another email or number",\n    "addPhone"',
        replace: '    "another": "Use another email or number",\n    "anotherEmail": "Use another email",\n    "addPhone"',
      },
      // A theme from core 0.14.0 or older has no phone words yet, so it gets anotherNumber too (#1883).
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '    "another": "Use another email or number",\n    "create"',
        replace: '    "another": "Use another email or number",\n    "anotherEmail": "Use another email",\n    "anotherNumber": "Use another number",\n    "create"',
      },
      // #1914: a cart view from before #1641 names each line by its id, so a version's lines with other answers are told apart.
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'key={line.versionId}', replace: 'key={line.lineId ?? line.versionId}' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.setQuantity(line.versionId, line.quantity - 1)', replace: 'page.setQuantity(line.versionId, line.quantity - 1, line.lineId)' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.setQuantity(line.versionId, line.quantity + 1)', replace: 'page.setQuantity(line.versionId, line.quantity + 1, line.lineId)' },
      { kind: 'replace', paths: ['src/theme/components/interactive/CartView.tsx'], find: 'page.remove(line.versionId)', replace: 'page.remove(line.versionId, line.lineId)' },
    ],
  },
  // #1606: 2.0.0 ships #1490's sign-in pages and #1598's loading skeletons, with both cards' codemods.
  {
    version: '2.0.0',
    kind: 'major',
    security: false,
    notes: [
      'The sign-in, create-account and reset-password pages no longer guess the store\'s sign-in ways (#1490): `useSignIn()` now says `waysKnown`, false from the first draw of a live page until the Shop API has answered, and a theme draws only its heading until then, so the tabs and fields appear once, from the store\'s setting, and never jump (before, an email-only form was drawn first and the Mobile number tab or form popped in afterwards).',
      '`ways` itself is unchanged (email only until the answer, both on a preview), so a theme that does not read `waysKnown` draws as it always did. A theme that draws its own sign-in view adds `if (!s.waysKnown) return <section><h1>{title}</h1></section>` after its preview check.',
      'The codemods add that check to the shipped sign-in view of the Classic, Baseline, Beauty, Electronics, Fashion, Grocery, Home and Jewelry themes; a theme that changed the view places it itself.',
      'The starting themes draw a skeleton while a page loads (#1598): grey blocks in the page\'s own layout instead of a "Loading …" line, with a lighter band of the page colour sweeping across them every 1.6 seconds (none when the shopper asks for reduced motion). The cart shows line rows beside its summary, checkout its step cards beside the order summary, the order, account, orders and wishlist their rows and cards, the product page its picture and details, the blog and content pages their cards and lines, a collection a title bar until its name arrives, and a listing a row of grey product cells while more products load. Each view keeps its "Loading …" words for screen readers, as a hidden heading or label.',
      'No theme has to change. The codemods rewrite each loading block of a Baseline, Classic or category theme that still has the shipped markup, and add the skeleton classes to its shop styles, the `shimmer` keyframes (in `theme.css` with `--animate-shimmer`, or in Classic\'s shop and product modules) (`skeletonText`, `skeletonShort`, `skeletonTitle`, `skeletonPhoto`, `skeletonCover`, `skeletonDot`, `skeletonButton` and `srOnly`), `loadingPicture` to its product styles and `orderRow` to its account styles, and lets `ProductGrid` draw placeholder cells after its products (`placeholders`). A theme that draws its own loading states keeps them; to match, draw blocks in the theme\'s soft colour shaped like the loaded page, sweep them with the same keyframes, and keep the loading words for screen readers.',
      'Themes may show that Add to cart is working (#1292): `<AddToCart>` and `<BuyNow>` accept a function as their children, which gets `{ busy }` from the press until the engine answers, and the button carries `aria-busy` while busy. A plain child works as before.',
      'A `theme.css` whose last token was changed gets `--animate-shimmer` at the top of its `@theme` block, with keyframes that sweep a band of the page colour over each block\'s own colour (#1890).',
      'The validator lets a theme do more (2026-11-12): words and numbers may be written in the code (checked for invented prices, stock, urgency, ratings and countdowns as content is), any CSS or motion property may animate, more elements and attributes, `lucide-react` icons, Google Fonts listed in `theme.css`, and larger page budgets (200 KB JavaScript, 120 KB CSS, gzipped). A theme that passed before still passes.',
      'Core\'s `<SizeChart>` window has a cm | in switch (#1571); no theme has to change.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/SignInView.tsx'],
        find: '  if (s.previewOnly) {\n    return (\n      <section className={styles.auth}>\n        <h1 className={styles.title}>{title}</h1>\n        <p className={styles.alert} role="status">\n          {t(\'shop.account.preview\')}\n        </p>\n        <Link href="/" className={shop.secondary}>\n          {t(\'shop.order.keepShopping\')}\n        </Link>\n      </section>\n    )\n  }\n\n  // Sign-in and create account offer the ways the store turned on; a code to a number makes the account, with no password.\n',
        replace: '  if (s.previewOnly) {\n    return (\n      <section className={styles.auth}>\n        <h1 className={styles.title}>{title}</h1>\n        <p className={styles.alert} role="status">\n          {t(\'shop.account.preview\')}\n        </p>\n        <Link href="/" className={shop.secondary}>\n          {t(\'shop.order.keepShopping\')}\n        </Link>\n      </section>\n    )\n  }\n\n  // The store\'s setting isn\'t known until it answers: no tabs or fields yet, so the form is drawn once, from the setting, and never jumps (#1490).\n  if (!s.waysKnown) {\n    return (\n      <section className={styles.auth} aria-busy="true">\n        <h1 className={styles.title}>{title}</h1>\n      </section>\n    )\n  }\n\n  // Sign-in and create account offer the ways the store turned on; a code to a number makes the account, with no password.\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/SignInView.tsx'],
        find: '  if (s.previewOnly) {\n    return (\n      <section className={styles.auth}>\n        <h1 className={styles.title}>{title}</h1>\n        <p className={styles.alert} role="status">\n          {t(\'shop.account.preview\')}\n        </p>\n        <Link href="/" className={shop.secondary}>\n          {t(\'shop.order.keepShopping\')}\n        </Link>\n      </section>\n    )\n  }\n\n  const byPhone = purpose === \'signIn\' && (channel === \'phone\' || !s.ways.email)\n',
        replace: '  if (s.previewOnly) {\n    return (\n      <section className={styles.auth}>\n        <h1 className={styles.title}>{title}</h1>\n        <p className={styles.alert} role="status">\n          {t(\'shop.account.preview\')}\n        </p>\n        <Link href="/" className={shop.secondary}>\n          {t(\'shop.order.keepShopping\')}\n        </Link>\n      </section>\n    )\n  }\n\n  // The store\'s setting isn\'t known until it answers: no tabs or fields yet, so the form is drawn once, from the setting, and never jumps (#1490).\n  if (!s.waysKnown) {\n    return (\n      <section className={styles.auth} aria-busy="true">\n        <h1 className={styles.title}>{title}</h1>\n      </section>\n    )\n  }\n\n  const byPhone = purpose === \'signIn\' && (channel === \'phone\' || !s.ways.email)\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/CartView.tsx'],
        find: '        <h1 className={shop.title}>{t(\'shop.cart.title\')}</h1>\n        <p className={shop.lead}>{t(\'shop.cart.loading\')}</p>\n      </section>',
        replace: '        <h1 className={shop.title}>{t(\'shop.cart.title\')}</h1>\n        <p className={shop.srOnly}>{t(\'shop.cart.loading\')}</p>\n        <div className={styles.cart}>\n          <ul className={styles.lines}>\n            {[0, 1].map((i) => (\n              <li key={i} className={styles.line}>\n                <span className={shop.skeletonPhoto} />\n                <div className={styles.info}>\n                  <span className={shop.skeletonText} />\n                  <span className={shop.skeletonShort} />\n                </div>\n              </li>\n            ))}\n          </ul>\n          <aside className={styles.side}>\n            <h2 className={styles.sideTitle}>{t(\'shop.cart.summary\')}</h2>\n            <span className={shop.skeletonText} />\n            <span className={shop.skeletonText} />\n            <span className={shop.skeletonShort} />\n            <span className={shop.skeletonButton} />\n          </aside>\n        </div>\n      </section>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/CheckoutView.tsx'],
        find: '    return (\n      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.title}>{t(\'shop.checkout.title\')}</h1>\n        <p className={shop.lead}>{t(\'shop.checkout.loading\')}</p>\n      </section>',
        replace: '    return (\n      <section className={styles.page} aria-busy="true">\n        <h1 className={styles.title}>{t(\'shop.checkout.title\')}</h1>\n        <p className={shop.srOnly}>{t(\'shop.checkout.loading\')}</p>\n        <div className={styles.layout}>\n          <ol className={styles.steps}>\n            {[0, 1, 2, 3].map((i) => (\n              <li key={i} className={styles.step}>\n                <div className={styles.stepHead}>\n                  <span className={shop.skeletonDot} />\n                  <span className={shop.skeletonText} />\n                </div>\n              </li>\n            ))}\n          </ol>\n          <aside className={styles.side}>\n            <h2 className={styles.sideTitle}>{t(\'shop.checkout.summary\')}</h2>\n            <span className={shop.skeletonText} />\n            <span className={shop.skeletonText} />\n            <span className={shop.skeletonShort} />\n          </aside>\n        </div>\n      </section>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/OrderView.tsx'],
        find: '      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.title}>{t(\'shop.order.loading\')}</h1>\n      </section>',
        replace: '      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.srOnly}>{t(\'shop.order.loading\')}</h1>\n        <div className={styles.order}>\n          <div className={styles.main}>\n            <div className={styles.head}>\n              <span className={shop.skeletonTitle} />\n              <span className={shop.skeletonShort} />\n            </div>\n            <div className={styles.card}>\n              <span className={shop.skeletonText} />\n              <span className={shop.skeletonText} />\n              <span className={shop.skeletonShort} />\n            </div>\n          </div>\n          <aside className={styles.side}>\n            {[0, 1, 2].map((i) => (\n              <span key={i} className={shop.skeletonText} />\n            ))}\n            <span className={shop.skeletonShort} />\n          </aside>\n        </div>\n      </section>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/AccountView.tsx'],
        find: '      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.title}>{t(\'pages.account.title\')}</h1>\n      </section>',
        replace: '      <section className={shop.page} aria-busy="true">\n        <div className={styles.hello}>\n          <h1 className={styles.title}>{t(\'pages.account.title\')}</h1>\n        </div>\n        <div className={styles.account}>\n          <div className={styles.nav}>\n            {[0, 1, 2, 3].map((i) => (\n              <span key={i} className={shop.skeletonShort} />\n            ))}\n          </div>\n          <div className={styles.card}>\n            <span className={shop.skeletonTitle} />\n            <span className={shop.skeletonText} />\n            <span className={shop.skeletonText} />\n          </div>\n        </div>\n      </section>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/AccountView.tsx'],
        find: '      <Card title={t(\'shop.orders.title\')}>\n        <p className={styles.note} aria-busy="true">\n          {t(\'shop.orders.loading\')}\n        </p>\n      </Card>',
        replace: '      <Card title={t(\'shop.orders.title\')}>\n        <div aria-busy="true">\n          <p className={shop.srOnly}>{t(\'shop.orders.loading\')}</p>\n          <ul className={styles.orders}>\n            {[0, 1, 2].map((i) => (\n              <li key={i} className={styles.orderRow}>\n                <span className={shop.skeletonShort} />\n                <span className={shop.skeletonShort} />\n              </li>\n            ))}\n          </ul>\n        </div>\n      </Card>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/WishlistList.tsx'],
        find: '        <h2 className={styles.cardTitle}>{t(\'shop.wishlist.title\')}</h2>\n        <p className={styles.note} aria-busy="true">\n          {t(\'shop.wishlist.loading\')}\n        </p>\n      </div>',
        replace: '        <h2 className={styles.cardTitle}>{t(\'shop.wishlist.title\')}</h2>\n        <ul className={styles.wishlist} aria-busy="true" aria-label={t(\'shop.wishlist.loading\')}>\n          {[0, 1, 2].map((i) => (\n            <li key={i} className={styles.wished}>\n              <div className={shop.skeletonPicture} />\n              <span className={shop.skeletonText} />\n              <span className={shop.skeletonShort} />\n              <span className={shop.skeletonButton} />\n              <span className={shop.skeletonButton} />\n            </li>\n          ))}\n        </ul>\n      </div>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/BlogView.tsx'],
        find: '      </header>\n      {blog.status === \'loading\' ? <p className={shop.lead}>{t(\'pages.blog.loading\')}</p> : null}\n      {blog.status === \'error\' ? (',
        replace: '      </header>\n      {blog.status === \'loading\' ? (\n        <div className={styles.posts} aria-busy="true" aria-label={t(\'pages.blog.loading\')}>\n          {[0, 1, 2].map((i) => (\n            <div key={i} className={styles.post}>\n              <span className={shop.skeletonCover} />\n              <span className={shop.skeletonShort} />\n              <span className={shop.skeletonText} />\n            </div>\n          ))}\n        </div>\n      ) : null}\n      {blog.status === \'error\' ? (',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/BlogPostView.tsx'],
        find: '    return (\n      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.title}>{t(\'pages.blog.loadingPost\')}</h1>\n      </section>\n    )',
        replace: '    return (\n      <article className={styles.article} aria-busy="true">\n        <h1 className={shop.srOnly}>{t(\'pages.blog.loadingPost\')}</h1>\n        <span className={shop.skeletonShort} />\n        <span className={shop.skeletonTitle} />\n        <span className={shop.skeletonCover} />\n        {[0, 1, 2, 3].map((i) => (\n          <span key={i} className={shop.skeletonText} />\n        ))}\n      </article>\n    )',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/ContentView.tsx'],
        find: '    return (\n      <section className={shop.page} aria-busy="true">\n        <h1 className={shop.title}>{t(\'pages.content.loading\')}</h1>\n      </section>\n    )',
        replace: '    return (\n      <article className={styles.article} aria-busy="true">\n        <h1 className={shop.srOnly}>{t(\'pages.content.loading\')}</h1>\n        <span className={shop.skeletonTitle} />\n        {[0, 1, 2, 3].map((i) => (\n          <span key={i} className={shop.skeletonText} />\n        ))}\n        <span className={shop.skeletonShort} />\n      </article>\n    )',
      },
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: '            <div className={styles.product} aria-busy="true">\n              <div className={styles.noPicture} />\n              <div className={styles.info}>\n                <h1 className={styles.loadingTitle}>{t(\'shop.product.loading\')}</h1>\n              </div>',
        replace: '            <div className={styles.product} aria-busy="true">\n              <div className={styles.loadingPicture} />\n              <div className={styles.info}>\n                <h1 className={shop.srOnly}>{t(\'shop.product.loading\')}</h1>\n                <span className={shop.skeletonTitle} />\n                <span className={shop.skeletonShort} />\n                <span className={shop.skeletonButton} />\n                <span className={shop.skeletonText} />\n                <span className={shop.skeletonText} />\n                <span className={shop.skeletonText} />\n              </div>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/pages/CollectionPage.tsx'],
        find: '            <header className={styles.intro}>\n              <h1 className={styles.title}>{name ?? t(\'shop.collection.loading\')}</h1>\n              {lead ? <p className={styles.lead}>{lead}</p> : null}',
        replace: '            <header className={styles.intro}>\n              {name !== null ? (\n                <h1 className={styles.title}>{name}</h1>\n              ) : (\n                <>\n                  <h1 className={styles.srOnly}>{t(\'shop.collection.loading\')}</h1>\n                  <span className={styles.skeletonTitle} />\n                </>\n              )}\n              {lead ? <p className={styles.lead}>{lead}</p> : null}',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/Filters.tsx'],
        find: '      {listing.loadingMore ? (\n        <p className={styles.muted} role="status">\n          {t(\'shop.listing.loadingMore\')}',
        replace: '      {listing.loadingMore ? (\n        <p className={styles.srOnly} role="status">\n          {t(\'shop.listing.loadingMore\')}',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ListingResults.tsx'],
        find: '        ) : null}\n        {listing.status === \'ready\' ? <ProductGrid products={listing.items} /> : null}\n        <MoreOnScroll listing={listing} />',
        replace: '        ) : null}\n        {listing.status === \'ready\' ? <ProductGrid products={listing.items} placeholders={listing.loadingMore ? 4 : 0} /> : null}\n        <MoreOnScroll listing={listing} />',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '      ) : null}\n    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count }: { label: string; count: number }) => (',
        replace: '      ) : null}\n    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />\n        <div className={styles.skeletonLine} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count }: { label: string; count: number }) => (',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
        replace: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-soft animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-soft animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-soft animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-soft animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-soft animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/product.tsx'],
        find: '  legal: clsx(\'block w-full [--df-sealed-size:14px]\'),\n  loadingTitle: clsx(\'m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.15] wrap-anywhere [text-transform:var(--heading-case)] text-muted text-[20px]\'),\n  media: clsx(\'block w-full h-full object-cover\'),\n  noPicture: clsx(\'aspect-[4/5] rounded-card [background:var(--picture-alt)]\'),',
        replace: '  legal: clsx(\'block w-full [--df-sealed-size:14px]\'),\n  media: clsx(\'block w-full h-full object-cover\'),\n  loadingPicture: clsx(\'aspect-[4/5] rounded-card bg-soft animate-shimmer\'),\n  noPicture: clsx(\'aspect-[4/5] rounded-card [background:var(--picture-alt)]\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/account.tsx'],
        find: '  order: clsx(\'p-4 border border-line flex items-center justify-between gap-y-3 gap-x-3 rounded-card bg-surface text-ink no-underline hover:border-ink-soft focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  orderFacts: clsx(\'flex min-w-0 flex-col gap-y-1 gap-x-1\'),',
        replace: '  order: clsx(\'p-4 border border-line flex items-center justify-between gap-y-3 gap-x-3 rounded-card bg-surface text-ink no-underline hover:border-ink-soft focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  orderRow: clsx(\'p-4 border border-line flex items-center justify-between gap-y-3 gap-x-3 rounded-card bg-surface\'),\n  orderFacts: clsx(\'flex min-w-0 flex-col gap-y-1 gap-x-1\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --picture-alt: linear-gradient(160deg, #e2dcc4, #c8bc98);\n}\n',
        replace: '  --picture-alt: linear-gradient(160deg, #e2dcc4, #c8bc98);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '        <p className={styles.cardPrice}>\n          {product.from ? <span className={styles.from}>{t(\'shop.card.from\')}</span> : null}\n          <Price money={product.price} compareAt={product.compareAt} includesTax={store.pricesIncludeTax} locale={locale} t={t} className={styles.price} />\n        </p>\n      ) : null}\n    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, wide = false }: { label: string; count: number; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy="true" aria-label={label}>\n    {[...Array(count).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonCard}>',
        replace: '        <p className={styles.cardPrice}>\n          {product.from ? <span className={styles.from}>{t(\'shop.card.from\')}</span> : null}\n          <Price money={product.price} compareAt={product.compareAt} includesTax={store.pricesIncludeTax} locale={locale} t={t} className={styles.price} />\n        </p>\n      ) : null}\n    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonCard}>\n          <div className={styles.skeletonPicture} />\n          <div className={styles.skeletonLine} />\n        </div>\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, wide = false }: { label: string; count: number; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy="true" aria-label={label}>\n    {[...Array(count).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonCard}>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  skeletonCard: clsx(\'h-full box-border flex flex-col gap-y-3 rounded-card bg-soft p-2.5 pb-4 min-[900px]:p-3 min-[900px]:pb-5\'),\n  skeletonLine: clsx(\'w-[60%] h-3.5 rounded-[6px] bg-tint\'),\n  skeletonPicture: clsx(\'aspect-square rounded-[16px] bg-tint\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
        replace: '  skeletonCard: clsx(\'h-full box-border flex flex-col gap-y-3 rounded-card bg-soft p-2.5 pb-4 min-[900px]:p-3 min-[900px]:pb-5\'),\n  skeletonLine: clsx(\'w-[60%] h-3.5 rounded-[6px] bg-tint animate-shimmer\'),\n  skeletonPicture: clsx(\'aspect-square rounded-[16px] bg-tint animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-tint animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-tint animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-tint animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-tint animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-tint animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-tint animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-tint animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --color-tone-3d2232-18: rgb(61 34 50 / 0.18);\n}\n',
        replace: '  --color-tone-3d2232-18: rgb(61 34 50 / 0.18);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-tint) 40%, var(--color-bg) 50%, var(--color-tint) 60%) 150% 0 / 200% 100% var(--color-tint);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-tint) 40%, var(--color-bg) 50%, var(--color-tint) 60%) -50% 0 / 200% 100% var(--color-tint);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '      </Link>\n    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count }: { label: string; count: number }) => (',
        replace: '      </Link>\n    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />\n        <div className={styles.skeletonLine} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count }: { label: string; count: number }) => (',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/shop.module.css'],
        find: '  background: var(--soft);\n}\n\n.notice {\n  display: flex;\n  flex-direction: column;',
        replace: '  background: var(--soft);\n}\n\n.skeletonText,\n.skeletonShort,\n.skeletonTitle,\n.skeletonPhoto,\n.skeletonCover,\n.skeletonDot,\n.skeletonButton {\n  display: block;\n  border-radius: 6px;\n  background: var(--soft);\n}\n\n.skeletonText {\n  width: 100%;\n  max-width: 28rem;\n  height: 14px;\n}\n\n.skeletonShort {\n  width: 40%;\n  height: 14px;\n}\n\n.skeletonTitle {\n  width: min(100%, 16rem);\n  height: 28px;\n  border-radius: 8px;\n}\n\n.skeletonPhoto {\n  width: 88px;\n  height: 110px;\n  border-radius: calc(var(--radius) - 4px);\n}\n\n.skeletonCover {\n  aspect-ratio: 3 / 2;\n  border-radius: var(--radius);\n}\n\n.skeletonDot {\n  flex-shrink: 0;\n  width: 26px;\n  height: 26px;\n  border-radius: 50%;\n}\n\n.skeletonButton {\n  width: 100%;\n  height: 48px;\n  border-radius: var(--button-radius);\n}\n\n.skeletonPicture,\n.skeletonLine,\n.skeletonText,\n.skeletonShort,\n.skeletonTitle,\n.skeletonPhoto,\n.skeletonCover,\n.skeletonDot,\n.skeletonButton {\n  animation: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--soft) 40%, var(--bg) 50%, var(--soft) 60%) 150% 0 / 200% 100% var(--soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--soft) 40%, var(--bg) 50%, var(--soft) 60%) -50% 0 / 200% 100% var(--soft);\n  }\n}\n\n.srOnly {\n  position: absolute;\n  overflow: hidden;\n  width: 1px;\n  height: 1px;\n  margin: -1px;\n  padding: 0;\n  border: 0;\n  clip-path: inset(50%);\n  white-space: nowrap;\n}\n\n.notice {\n  display: flex;\n  flex-direction: column;',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/product.module.css'],
        find: '  background: var(--picture-alt);\n}\n\n.thumbs {\n  display: flex;\n  flex-wrap: wrap;',
        replace: '  background: var(--picture-alt);\n}\n\n.loadingPicture {\n  aspect-ratio: 4 / 5;\n  border-radius: var(--radius);\n  background: var(--soft);\n  animation: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--soft) 40%, var(--bg) 50%, var(--soft) 60%) 150% 0 / 200% 100% var(--soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--soft) 40%, var(--bg) 50%, var(--soft) 60%) -50% 0 / 200% 100% var(--soft);\n  }\n}\n\n.thumbs {\n  display: flex;\n  flex-wrap: wrap;',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/product.module.css'],
        find: '\n.title,\n.loadingTitle {\n  margin: 0;',
        replace: '\n.title {\n  margin: 0;',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/product.module.css'],
        find: '\n.loadingTitle {\n  color: var(--muted);\n  font-size: 20px;\n}\n\n.price {',
        replace: '\n.price {',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/account.module.css'],
        find: '\n.order {\n  display: flex;',
        replace: '\n.order,\n.orderRow {\n  display: flex;',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '        <p className={styles.cardPrice}>\n          {product.from ? <span className={styles.from}>{t(\'shop.card.from\')}</span> : null}\n          <Price money={product.price} compareAt={product.compareAt} includesTax={store.pricesIncludeTax} locale={locale} t={t} className={styles.price} />\n        </p>\n      ) : null}\n    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, wide = false }: { label: string; count: number; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy="true" aria-label={label}>\n    {[...Array(count).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />',
        replace: '        <p className={styles.cardPrice}>\n          {product.from ? <span className={styles.from}>{t(\'shop.card.from\')}</span> : null}\n          <Price money={product.price} compareAt={product.compareAt} includesTax={store.pricesIncludeTax} locale={locale} t={t} className={styles.price} />\n        </p>\n      ) : null}\n    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />\n        <div className={styles.skeletonLine} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, wide = false }: { label: string; count: number; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy="true" aria-label={label}>\n    {[...Array(count).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft\'),\n  skeletonPicture: clsx(\'aspect-square rounded-card bg-soft\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
        replace: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonPicture: clsx(\'aspect-square rounded-card bg-soft animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-soft animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-soft animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-soft animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-soft animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-soft animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-0.75 px-2.5 absolute rounded-full text-[12px] font-semibold top-auto right-2.5 bottom-2.5 left-auto bg-ink text-bg\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --color-shade-92: rgb(11 13 18 / 0.92);\n}\n',
        replace: '  --color-shade-92: rgb(11 13 18 / 0.92);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --color-shade-60: rgb(0 0 0 / 0.6);\n}\n',
        replace: '  --color-shade-60: rgb(0 0 0 / 0.6);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive; `list` and `cell` match the loaded grid. */',
        replace: '    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonCard}>\n          <div className={styles.skeletonPicture} />\n          <div className={styles.skeletonLine} />\n        </div>\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive; `list` and `cell` match the loaded grid. */',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft\'),\n  skeletonCard: clsx(\'box-border p-2.5 border border-line rounded-card bg-surface\'),\n  skeletonPicture: clsx(\'aspect-square rounded-[9px] bg-soft\'),\n  soldOut: clsx(\'py-0.5 px-2 absolute rounded-[6px] text-[11px] font-bold top-2 right-2 bottom-auto left-auto bg-ink text-bg\'),',
        replace: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonCard: clsx(\'box-border p-2.5 border border-line rounded-card bg-surface\'),\n  skeletonPicture: clsx(\'aspect-square rounded-[9px] bg-soft animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-soft animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-soft animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-soft animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-soft animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-soft animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-0.5 px-2 absolute rounded-[6px] text-[11px] font-bold top-2 right-2 bottom-auto left-auto bg-ink text-bg\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/product.tsx'],
        find: '  legal: clsx(\'block w-full [--df-sealed-size:14px]\'),\n  loadingTitle: clsx(\'m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.15] wrap-anywhere [text-transform:var(--heading-case)] text-muted text-[20px]\'),\n  media: clsx(\'block w-full h-full object-cover\'),\n  noPicture: clsx(\'aspect-square rounded-card [background:var(--picture-alt)]\'),',
        replace: '  legal: clsx(\'block w-full [--df-sealed-size:14px]\'),\n  media: clsx(\'block w-full h-full object-cover\'),\n  loadingPicture: clsx(\'aspect-square rounded-card bg-soft animate-shimmer\'),\n  noPicture: clsx(\'aspect-square rounded-card [background:var(--picture-alt)]\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --color-shade-12: rgb(22 35 26 / 0.12);\n}\n',
        replace: '  --color-shade-12: rgb(22 35 26 / 0.12);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/ProductCard.tsx'],
        find: '      ) : null}\n    </article>\n  )\n}\n\nexport const ProductGrid = ({ products, wide = false }: { products: readonly Card[]; wide?: boolean }) => (\n  <ul className={wide ? styles.gridWide : styles.grid}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, list = styles.grid, cell = styles.cell }: { label: string; count: number; list?: string; cell?: string }) => (',
        replace: '      ) : null}\n    </article>\n  )\n}\n\n/** `placeholders`: that many cells shaped like the placeholder\'s, after the products, while more load. */\nexport const ProductGrid = ({ products, wide = false, placeholders = 0 }: { products: readonly Card[]; wide?: boolean; placeholders?: number }) => (\n  <ul className={wide ? styles.gridWide : styles.grid} aria-busy={placeholders > 0 || undefined}>\n    {products.map((p) => (\n      <li key={p.id} className={styles.cell}>\n        <ProductCard product={p} />\n      </li>\n    ))}\n    {[...Array(placeholders).keys()].map((i) => (\n      <li key={i} className={styles.cell}>\n        <div className={styles.skeletonPicture} />\n        <div className={styles.skeletonLine} />\n      </li>\n    ))}\n  </ul>\n)\n\n/** The grid\'s shape while its products load, so nothing moves when they arrive. */\nexport const GridPlaceholder = ({ label, count, list = styles.grid, cell = styles.cell }: { label: string; count: number; list?: string; cell?: string }) => (',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft\'),\n  soldOut: clsx(\'py-1 px-3 absolute rounded-full text-[12px] font-bold top-auto right-3 bottom-3 left-auto bg-olive text-footer-ink\'),',
        replace: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] [font-size:inherit] [font-style:inherit] [line-height:inherit] font-semibold no-underline cursor-pointer bg-surface text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-soft animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-soft animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-soft animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-soft animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-soft animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-1 px-3 absolute rounded-full text-[12px] font-bold top-auto right-3 bottom-3 left-auto bg-olive text-footer-ink\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --color-tone-2f2b22-16: rgb(47 43 34 / 0.16);\n}\n',
        replace: '  --color-tone-2f2b22-16: rgb(47 43 34 / 0.16);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/styles/shop.tsx'],
        find: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] text-[12px] [font-style:inherit] [line-height:inherit] font-semibold tracking-[0.2em] uppercase no-underline cursor-pointer bg-transparent border-ink text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft\'),\n  soldOut: clsx(\'py-1 px-2.5 absolute top-auto right-3 bottom-3 left-auto bg-ink text-bg text-[10px] font-semibold tracking-[0.2em] uppercase\'),',
        replace: '  secondary: clsx(\'py-0 px-5.5 border border-line inline-flex min-h-12 items-center justify-center self-start rounded-button [font-family:inherit] text-[12px] [font-style:inherit] [line-height:inherit] font-semibold tracking-[0.2em] uppercase no-underline cursor-pointer bg-transparent border-ink text-ink disabled:opacity-[0.6] disabled:cursor-default group-[:nth-child(n)]/shop-noticeActions:[align-self:auto] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]\'),\n  skeletonLine: clsx(\'mt-3 w-[60%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonPicture: clsx(\'aspect-[4/5] rounded-card bg-soft animate-shimmer\'),\n  skeletonButton: clsx(\'block w-full h-12 rounded-button bg-soft animate-shimmer\'),\n  skeletonCover: clsx(\'block aspect-[3/2] rounded-card bg-soft animate-shimmer\'),\n  skeletonDot: clsx(\'block w-6.5 h-6.5 shrink-0 rounded-full bg-soft animate-shimmer\'),\n  skeletonPhoto: clsx(\'block w-22 h-27.5 rounded-[calc(var(--radius-card)_-_4px)] bg-soft animate-shimmer\'),\n  skeletonShort: clsx(\'block w-[40%] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonText: clsx(\'block w-full max-w-[28rem] h-3.5 rounded-[6px] bg-soft animate-shimmer\'),\n  skeletonTitle: clsx(\'block w-[min(100%,16rem)] h-7 rounded-[8px] bg-soft animate-shimmer\'),\n  srOnly: clsx(\'absolute overflow-hidden w-px h-px -m-px p-0 border-0 [clip-path:inset(50%)] whitespace-nowrap\'),\n  soldOut: clsx(\'py-1 px-2.5 absolute top-auto right-3 bottom-3 left-auto bg-ink text-bg text-[10px] font-semibold tracking-[0.2em] uppercase\'),',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '  --picture-alt: linear-gradient(160deg, #f4eee3, #e6d8c0);\n}\n',
        replace: '  --picture-alt: linear-gradient(160deg, #f4eee3, #e6d8c0);\n  --animate-shimmer: shimmer 1.6s linear infinite;\n}\n\n@keyframes shimmer {\n  0% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) 150% 0 / 200% 100% var(--color-soft);\n  }\n  40%,\n  100% {\n    background: linear-gradient(90deg, var(--color-soft) 40%, var(--color-bg) 50%, var(--color-soft) 60%) -50% 0 / 200% 100% var(--color-soft);\n  }\n}\n',
      },
      // #1890: a theme.css whose last token the merchant changed, so none of the exact codemods above found it.
      {
        kind: 'replace',
        paths: ['src/theme/styles/theme.css'],
        find: '@theme {\n',
        unless: '--animate-shimmer',
        replace:
          '@keyframes shimmer {\n  0% {\n    background-image: linear-gradient(90deg, transparent 40%, var(--color-bg) 50%, transparent 60%);\n    background-size: 200% 100%;\n    background-position: 150% 0;\n  }\n  40%,\n  100% {\n    background-image: linear-gradient(90deg, transparent 40%, var(--color-bg) 50%, transparent 60%);\n    background-size: 200% 100%;\n    background-position: -50% 0;\n  }\n}\n\n@theme {\n  --animate-shimmer: shimmer 1.6s linear infinite;\n',
      },
    ],
  },
  {
    version: '1.0.0',
    kind: 'major',
    security: false,
    notes: [
      'The header menu now always draws the fixed links around the merchant\'s own items (#1481): Home, Shop all, the items of `useMenu().items` (or, while there are none, the automatic list of collections), About and Contact. Before, the merchant\'s first menu item replaced Shop all, About and Contact. The phone menu draws the same links.',
      '`useMenu` now keeps the menu a live page was built with and never asks the Shop API for another, so a header cannot change after the page has loaded and shows the same on every reload; a menu change reaches the live site with the next publish. The preview and the studio still load the current menu.',
      'The codemods rewrite the header of a Classic or Baseline theme that still has the shipped markup. A theme that draws its own header places the fixed links around `menu.items` itself and draws nothing that depends on the menu changing after load.',
      'A cart with an age-restricted product now asks for age confirmation at Review (#1443): `<PlaceOrder>` stays disabled until the box is ticked, and draws the box just above itself in a theme that doesn\'t place it, so no change is needed. To choose where it sits, place `<AgeConfirmation needed={c.needsAgeConfirmation} checked={c.ageConfirmed} onChange={c.confirmAge} t={t} />` above `<PlaceOrder>`; it renders nothing for other carts.',
      'The sealed `<Price>` no longer puts the word "Was" before the crossed-out compare-at price (#1357). No code change is needed: a theme that styles `::part(was)` keeps working; a theme or visual test that expects the text "Was {price}" must drop it.',
      'A product whose stock isn\'t tracked no longer says "In stock" (#1278): in `src/theme/pages/ProductPage.tsx`, show the stock `<p role="status">` only when an option is still to choose or `page.stock?.available` is a number. The last codemod makes that edit in a theme still holding a starting theme\'s text.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/Layout.tsx'],
        find: '              <Link href="/" className={styles.navLink}>\n                {t(\'common.nav.home\')}\n              </Link>\n              {menu.items.length ? (\n                menu.items.map((item) => <NavItem key={item.id} item={item} />)\n              ) : (\n                <>\n                  <Link href="/collections/all/" className={styles.navLink}>\n                    {t(\'common.nav.shopAll\')}\n                  </Link>\n                  {collections.map((c) => (\n                    <Link key={c.id} href={c.href} className={styles.navLink}>\n                      {c.name}\n                    </Link>\n                  ))}\n                  <Link href="/about/" className={styles.navLink}>\n                    {t(\'common.nav.about\')}\n                  </Link>\n                  <Link href="/contact/" className={styles.navLink}>\n                    {t(\'common.nav.contact\')}\n                  </Link>\n                </>\n              )}\n            </nav>',
        replace: '              <Link href="/" className={styles.navLink}>\n                {t(\'common.nav.home\')}\n              </Link>\n              <Link href="/collections/all/" className={styles.navLink}>\n                {t(\'common.nav.shopAll\')}\n              </Link>\n              {menu.items.length ? (\n                menu.items.map((item) => <NavItem key={item.id} item={item} />)\n              ) : (\n                collections.map((c) => (\n                  <Link key={c.id} href={c.href} className={styles.navLink}>\n                    {c.name}\n                  </Link>\n                ))\n              )}\n              <Link href="/about/" className={styles.navLink}>\n                {t(\'common.nav.about\')}\n              </Link>\n              <Link href="/contact/" className={styles.navLink}>\n                {t(\'common.nav.contact\')}\n              </Link>\n            </nav>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/Layout.tsx'],
        find: '              {menu.items.length ? (\n                menu.items.map((item) => <NavItem key={item.id} item={item} />)\n              ) : (\n                <Link href="/collections/all/" className={styles.navLink}>\n                  {t(\'common.nav.shop\')}\n                </Link>\n              )}\n              <Link href="/about/" className={styles.navLink}>',
        replace: '              <Link href="/collections/all/" className={styles.navLink}>\n                {t(\'common.nav.shop\')}\n              </Link>\n              {menu.items.map((item) => (\n                <NavItem key={item.id} item={item} />\n              ))}\n              <Link href="/about/" className={styles.navLink}>',
      },
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: '            <p className={styles.stock} role="status">\n              {firstMissing ? t(\'shop.product.choose\', { option: firstMissing.name }) : page.stock?.inStock ? t(\'shop.product.inStock\') : t(\'shop.product.outOfStock\')}\n            </p>',
        replace: '            {firstMissing || typeof page.stock?.available === \'number\' ? (\n              <p className={styles.stock} role="status">\n                {firstMissing ? t(\'shop.product.choose\', { option: firstMissing.name }) : page.stock?.inStock ? t(\'shop.product.inStock\') : t(\'shop.product.outOfStock\')}\n              </p>\n            ) : null}',
      },
    ],
  },
  {
    version: '0.14.0',
    kind: 'minor',
    security: false,
    notes: [
      'A theme may now hold its own PNG, JPEG and WebP images in `src/theme/media/` (#1405) and draw them with `<ThemeImage src="<name>" alt={…} ratio={…} />` (width over height) or name them in CSS as `url(media/<name>)`.',
      'A product\'s size chart is available (#1326): `useProduct().product.sizeChart` (null when the product has none) and `<SizeChart>` to show it.',
      'Both are optional; no theme has to change. The codemods place the size chart link under the options of a Classic product page that still has the shipped markup (#1462), each edit only where its own anchor is shipped; a theme that changed that markup, or whose import differs, places `<SizeChart chart={product.sizeChart} />` itself and imports `SizeChart` from core.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: 'RichText, useProduct, useStorefront }',
        replace: 'RichText, SizeChart, useProduct, useStorefront }',
      },
      // #1897: a page from core 0.2.0 imports no RichText, so the edit above misses it.
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: 'Link, Price, useProduct, useStorefront }',
        unless: 'SizeChart',
        replace: 'Link, Price, SizeChart, useProduct, useStorefront }',
      },
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: '<Options page={page} />\n            <p className={styles.stock} role="status">',
        replace: '<Options page={page} />\n            <SizeChart chart={product.sizeChart} className={styles.sizeLink} />\n            <p className={styles.stock} role="status">',
      },
      // The same place in the markup #1278 shipped, where the stock line shows only when there is stock to say.
      {
        kind: 'replace',
        paths: ['src/theme/pages/ProductPage.tsx'],
        find: '<Options page={page} />\n            {firstMissing || ',
        replace: '<Options page={page} />\n            <SizeChart chart={product.sizeChart} className={styles.sizeLink} />\n            {firstMissing || ',
      },
      {
        kind: 'replace',
        paths: ['src/theme/styles/product.module.css'],
        find: '.stock {\n  margin: 0;\n  color: var(--ink-soft);\n',
        replace:
          '.sizeLink {\n  align-self: flex-start;\n  min-height: 24px;\n  padding: 0;\n  border: 0;\n  background: none;\n  color: var(--ink);\n  font: inherit;\n  font-size: 14px;\n  text-decoration: underline;\n  cursor: pointer;\n}\n\n.sizeLink:focus-visible {\n  outline: 2px solid var(--focus);\n  outline-offset: 2px;\n}\n\n.stock {\n  color: var(--ink-soft);\n  margin: 0;\n',
      },
    ],
  },
  {
    version: '0.13.0',
    kind: 'minor',
    security: false,
    notes: [
      'Products can ask the shopper questions before buying (#1367, #1372). `AddToCart` and `BuyNow` open core\'s sealed customisation modal for a product that asks any; a product without questions adds as before, and the modal\'s code loads only when needed.',
      'A cart line now carries `answers`, `lineId` and `slug`, and the problem `check_answers` (word it, e.g. "Your choices need checking", beside `<EditAnswers>`). Show a customised line\'s answers with `<LineAnswers line={line} />` and offer Edit with `<EditAnswers line={line} />` under the line in the cart; both render nothing on a line without answers. The codemods add them to a cart view that still has the shipped markup; a theme that changed it places them itself.',
    ].join('\n'),
    codemods: [
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/CartView.tsx'],
        find: "import { CodeField, Image, Link, OrderSummary, Price, useCart, useStorefront, type CartLine } from '@dripfunnel/storefront-core/theme'",
        replace: "import { CodeField, EditAnswers, Image, LineAnswers, Link, OrderSummary, Price, useCart, useStorefront, type CartLine } from '@dripfunnel/storefront-core/theme'",
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/CartView.tsx'],
        find: '{line.versionName ? <p className={styles.version}>{line.versionName}</p> : null}',
        replace: '{line.versionName ? <p className={styles.version}>{line.versionName}</p> : null}\n                <LineAnswers line={line} className={styles.version} />\n                <EditAnswers line={line} className={styles.remove} />',
      },
      {
        kind: 'replace',
        paths: ['src/theme/components/interactive/CartView.tsx'],
        find: "line.problem === 'not_sold_here' ? t('shop.cart.problems.notSoldHere') : line.problem ? t('shop.cart.problems.unavailable') : null",
        replace: "line.problem === 'not_sold_here' ? t('shop.cart.problems.notSoldHere') : line.problem === 'check_answers' ? t('shop.cart.problems.checkAnswers') : line.problem ? t('shop.cart.problems.unavailable') : null",
      },
      {
        kind: 'replace',
        paths: ['content/*/shop.json'],
        find: '"notSoldHere": "Not sold where you are",',
        replace: '"notSoldHere": "Not sold where you are",\n      "checkAnswers": "Your choices need checking",',
      },
    ],
  },
  {
    version: '0.12.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only adds; no theme has to change.',
      'A listing can filter by price and load on scroll (#1385): `useListing` adds `priceBounds`, `priceRange` and `setPriceRange`, `<PriceRange>` draws the price filter, and `useLoadOnScroll` loads the next page as the end of the grid nears the screen. A theme that uses none of them keeps today\'s behaviour.',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.11.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only adds; no theme has to change.',
      '`useCheckout` can save a signed-in shopper\'s delivery address to their account (#1310): `canKeepAddress` says whether they may, and `saveAddress(address, true)` saves it. A theme that passes nothing keeps today\'s behaviour.',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.10.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every shipped theme passes unchanged; no codemod runs.',
      'A product card shows only the product\'s own photos (#1244): the validator\'s new `jsx/product-image` rule refuses a `<MerchantImage>` inside one product\'s render, so a theme that drew a store picture there must show the product\'s photo instead.',
      'Themes may use Tailwind v4 classes (#1239), more of motion with core keeping reduced motion itself (#1245), `useWishlist`, `useProducts({ sort: \'best-selling\' })` and `useOffers()`, and `<RichText>` for a product\'s formatted description.',
      '`AddToCart` and `BuyNow` stay disabled until the engine answers, so a second press no longer adds twice.',
      'In the studio frame, the hot reload swaps stylesheets too (#1240), and a store link stays under the frame\'s session path (#1296).',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.9.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only adds; no theme has to change.',
      "`seoFor` writes more of the head for every page (#1184): Twitter cards, `og:locale`, `og:image:alt`, hreflang alternates, WebSite with SearchAction on the home page, ItemList for a collection's products, the store's social profiles on Organization, and a product's description and every photo.",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.8.2',
    kind: 'patch',
    security: false,
    notes: [
      'No theme has to change.',
      'The checkout order summary shows each picture as a 320 px resized copy on the live site (#1168), and sign-in counts the shop as email only until its sign-in options answer (#1173).',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.8.1',
    kind: 'patch',
    security: false,
    notes: [
      'No theme has to change.',
      "`PhoneField`'s country list no longer re-renders on every keystroke in the form around it (#1153), so a checkout with two phone fields stays quick.",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.8.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only adds; no theme has to change.',
      '`PhoneField` takes a mobile number as a country code dropdown and the number, saved as E.164 with no spaces (#1147); `AddressFields` uses it, and a theme may switch its own contact or sign-in phone field from `TextField` to it (`codeLabel`, `country`, `locale`).',
      "Checkout shows the delivery step only once the cart has a delivery address (#1145), and a listing keeps its filter panel while a new filter or sort loads (#1134).",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.7.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only adds; no theme has to change.',
      "`<StoreLogo className>` shows the store's logo from Site settings › Brand, or its name while it has none (#1129); a theme may put it in its header in place of the name.",
      "Every page's head carries the store's favicon (#1129), and a live page's pictures stay on their asset-host copies after it loads, with checkout asking the Shop API less (#1105).",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.6.1',
    kind: 'patch',
    security: false,
    notes: [
      'No theme has to change.',
      "The publish gate's visual diff runs the live site's own scripts from the asset host (#1092), so an upgrade is compared with the live site as shoppers see it and refused only for a real change of look.",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.6.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every change only accepts more; no theme has to change.',
      "The theme guard accepts a t() key typed as a list of written names (['hero.one', 'hero.two'] as const), each checked against every language, and CSS transitions and keyframes on colours, backgrounds, box-shadow, fill and stroke as well as transform, opacity and filter.",
      "The publish gate's visual diff gives the live page the same shop data as the new build (#1087), so an upgrade is refused only for a real change of look.",
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.5.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every addition is optional; no theme has to change.',
      'SearchField takes `suggest`, how many products (up to 4) to list under the box while the shopper types, each with its picture, name and sealed <Price>, then "See all results". Core renders the list (<ul role="listbox">) and a <p role="status"> for "No products match" inside the form; style them through the form\'s class, and keep the list\'s `hidden` working (never set `display` on the <ul>).',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.4.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every addition is optional, except that a product page must keep the sealed <Price> and <LegalNotices> placed when its product gives them, and stay whole with very long names and no photo (below); the publish gate refuses one that doesn\'t.',
      'The live site now builds a page for each product, version and collection, with the catalogue already in it (ARCHITECTURE §4.2): useProduct, useCollection, useListing, useProducts, useCollections and useMenu return their data on the first render there, and the browser refreshes it from the Shop API after load. The studio and the preview load as before.',
      'The publish gate checks those pages: a product page must place the sealed <Price> when the product (or the version its address names) has a price, and <LegalNotices> when the product has compliance details for the store\'s market or everywhere. A theme that shows product.legal through LegalNotices and the chosen price through Price already passes; one that hides either must place it.',
      'The long-names edge case now also stretches product and collection names and descriptions and removes their pictures, so a product page must stay whole with a 200-character name and no photo.',
      'An item page\'s title is its own (the product\'s or collection\'s search title, else its name), as useHead sets it.',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.3.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every addition is optional; no theme has to change.',
      'MerchantImage (from ./theme) draws a picture the merchant chose in Storefront › Assets. Give it the asset id as `asset`, written as a value in the theme\'s content (never an address), plus `alt` and `ratio`; it renders nothing for the content value `none`. Core fetches the file, so a theme still never writes an address.',
    ].join('\n'),
    codemods: [],
  },
  {
    version: '0.2.0',
    kind: 'minor',
    security: false,
    notes: [
      'Every addition is optional, except that a theme must not assume the delivery step is always present (below).',
      'useOrder().order.tracking is new (OrderTracking, TrackingStep, TrackingState from ./theme): an own-delivery order\'s steps, the rider while assigned, and the handover code, all in core\'s words. It is null for other orders; a theme may show it on the order page, as the baseline\'s DeliveryTracking does.',
      'Link now renders a tel: address with a dialable number as a link; any other tel: address is still refused.',
      'useCheckout skips the delivery step when a store offers exactly one shipping method and applies it for the shopper. A theme that renders the steps useCheckout gives needs no change; one that assumes a delivery step always comes between address and payment must follow the steps instead.',
      'AddressFields can end with a map pin (AddressDraft.pin, CartAddress.pin), shown only when the store has a map set up.',
      'storeCsp takes the page path, and pageHeaders passes it to the csp callback; both are used by core\'s build, not by themes.',
    ].join('\n'),
    codemods: [],
  },
]

const parts = (version: string) => version.split('-')[0]?.split('.').map(Number) ?? []
const devRun = (version: string) => Number(version.split('-dev.')[1] ?? Number.POSITIVE_INFINITY)

/** Semver order of two `x.y.z` or `x.y.z-dev.<run>` versions: negative when `a` is older; a release is newer than its dev builds. */
export const compareVersions = (a: string, b: string): number => {
  const [pa, pb] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  const [ra, rb] = [devRun(a), devRun(b)]
  return ra === rb ? 0 : ra < rb ? -1 : 1
}

/** The notes of every release after `from`, up to and including `to`, oldest first. */
export const notesBetween = (from: string, to: string, notes: readonly UpgradeNote[] = coreUpgradeNotes): UpgradeNote[] =>
  notes.filter((n) => compareVersions(n.version, from) > 0 && compareVersions(n.version, to) <= 0).sort((a, b) => compareVersions(a.version, b.version))
