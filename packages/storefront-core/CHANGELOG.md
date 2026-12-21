# @shopevy/storefront-core

## 5.0.1

### Patch Changes

- 1c4df33: Core's browser tests allow two minutes for the browser to start on a busy CI runner. Nothing a store runs changes.
- 72e2736: Checkout offers a signed-in shopper their saved address (#2037): the new `SavedAddressChoice` shows the default one (else the first) selected, with "Use a different address", in place of the delivery address form. An address in a country the checkout doesn't deliver to isn't offered. `useCheckout`'s `countries` starts with the countries of the market the shopper is in, else the primary market's, so Country and the phone code start there instead of at the first market listed.
  
  A major, since a store's checkout looks different. The 5.0.1 codemods wrap the delivery address form of a store that still has the shipped one. A theme that changed that step does it by hand: put the form inside `<SavedAddressChoice checkout={c} submit={…}>` as a function of the address it starts from, `{(start) => …addressDraft(start, c.countries[0] ?? '')…}`.
- 7998cc2: In the customisation modal, an uploaded photo's long file name stays inside its tile and ends in "…". Before, it ran past the tile's edges. No theme changes.
- 96ba12c: Checkout's Country list holds every country when one of the store's markets is "Everywhere else" (#1991). Before, it held only the countries the markets name, so a shopper anywhere else couldn't enter their address. The markets' own countries still come first. No theme changes.
- a4359db: An order a gift card covers in full can be placed at checkout. Before, the Shop API refused it, because `place()` sent the way to pay the shopper had chosen. No theme changes.
- c6966d6: A test's unused parameter is gone, so core's lint passes. Nothing a store runs changes.
- 65241ed: The sealed "Powered by Shopevy" line links to https://www.shopevy.com/in/ in a new tab. It looks as before, underlined on hover. No theme changes.
- 0787422: A product the shopper's market doesn't sell can't be added from its page (#1990). `useProduct` and its `product` gain `soldHere`; when it is false, `stock` and `version.stock` say it can't be bought, so a theme's Add to cart and Buy now are disabled. The 5.0.1 codemods make the stock line say "Not available in your country" in a store that still has the shipped one.
- e2f938c: Test that "Use a different address" moves focus to the form's first field, Full name. No behaviour change.
- 7a33170: A test's promise no longer uses `void` as a type argument, so core's lint passes. Nothing a store runs changes.
- 89201ba: A live page loads each catalogue picture at a size stored when the store was published, and a picture that fails to load is asked for again: from Cloudflare's resizer, then as the original. Before, a used-up Cloudflare limit left the picture blank. `Storefront` gains an optional `photoBase`. Cloudflare is asked for three sizes of a picture, where it was six. No theme changes.
- 9ad9606: A version with no price in the market's currency can't be added from the product page (#2048): `useProduct().soldHere` is false while it is chosen, as it already is for a product the market doesn't sell. Before, the cart refused it after it was added. No theme changes.
- 94e078b: Core's upgrade notes list 4.1.1 and 4.1.2, released from `main` (#2049, #2113), so an upgrade from either reads what each changed. Nothing a store runs changes.

## 5.0.0

### Major Changes

- a1a0f3f: One search box (#2030): the starting themes' Search page no longer draws a second one under the header's, and a `SearchField` with an empty `value` shows the searched words on the Search page, so the header's box keeps them. The 5.0.0 codemods take the page's box out of an older store whose header has a `SearchField`; a store with no search in its header keeps it. A codemod can now depend on another theme file (`onlyIf`). Search suggestions start from the first letter instead of the second.

### Minor Changes

- ffa1872: The sign-in, create-account and reset-password pages draw a skeleton while the store's sign-in ways load, where they showed a heading over a blank page. Every starting theme has it, and the 4.3.0 codemod adds it to an older store's sign-in view that still has the shipped markup. Under a market's own path (`/uk`) the sign-in ways are now asked for together with the market's settings instead of after them (`preloadSignInOptions`), so the form comes sooner.

## 4.2.0

### Minor Changes

- b489c13: `<MarketPicker className>`: a dropdown on the home page for changing market, when the store sells in two or more markets with an address of their own. It names the shopper's market, and each entry links to that market's home page (`/`, `/uk/`). It is drawn on the live shop only and asks for the markets in the browser, so a market added or removed shows without a publish. Every starting theme places it in the header's tools, and in the menu on phones; the 4.2.0 codemods add it to an older store's header that still has the shipped markup.
- 7df3d22: `<MarketPicker>` remembers the market a shopper picks, in the first-party cookie `df-market` (that market's home path, for a year). The edge opens it at the shop's main address, over the market of the shopper's country (#2024).
- bc618d8: Shiprocket Checkout ("Fastrr") beside a store's own checkout. `useFastrr()` says whether the store offers it (the Shop API's `fastrrCheckout`) and opens it for the cart (`startFastrrCheckout`, with `ageConfirmed` once an age-restricted cart's box is ticked), loading Fastrr's script and stylesheet only then and never in the studio frame. `<FastrrButton>` is "Checkout with Shiprocket" in core's words (`checkout.fastrr.*`), drawing nothing where the store doesn't offer it and saying why when Fastrr refuses the cart (a gift card, tax added on top or a delivery offer: the shopper uses the store's own checkout). Core's baseline checkout shows it above its steps, and every starting theme beside Checkout on the cart page and above the steps at checkout.
  
  Fastrr's webhook places the order a few seconds after the shopper lands on `/order/{id}/`, so `useOrder()` gains `awaitingOrder`: for a page reached from Fastrr (its `oid` parameter, or this tab having opened it for that cart) a missing order is asked again every 2.5 s for up to 90 s while `status` stays `loading`; the starting themes show "Confirming your order…" meanwhile (`order.confirming`, `order.confirmingLead`). A store's own theme needs no change: it shows its loading state while it waits.
  
  The store CSP takes `fastrr` among `payments`, adding Fastrr's host (`checkout-ui.shiprocket.com`; live only, no test host) to `script-src`, `style-src` and `frame-src`.

### Patch Changes

- 2b30712: `useLoadOnScroll` no longer stops loading when a page it added pushed the list's end off the screen and the shopper scrolled back to it within the same frame: the observer reports only changes, so it now observes again and loads once the end is near. A blog or order list could stop at its second page (24 of 30 posts in the theme tests).

## 4.1.2

### Patch Changes

- The sealed "Powered by Shopevy" line links to https://www.shopevy.com/in/ in a new tab. It looks as before, underlined on hover. No theme changes.

## 4.1.1

### Patch Changes

- 2b30712: `useLoadOnScroll` no longer stops loading when a page it added pushed the list's end off the screen and the shopper scrolled back to it within the same frame: the observer reports only changes, so it now observes again and loads once the end is near. A blog or order list could stop at its second page (24 of 30 posts in the theme tests).
- 92e43cc: A test's unused parameter is gone, so core's lint passes. Nothing a store runs changes.
- bc618d8: Shiprocket Checkout ("Fastrr") beside a store's own checkout. `useFastrr()` says whether the store offers it (the Shop API's `fastrrCheckout`) and opens it for the cart (`startFastrrCheckout`, with `ageConfirmed` once an age-restricted cart's box is ticked), loading Fastrr's script and stylesheet only then and never in the studio frame. `<FastrrButton>` is "Checkout with Shiprocket" in core's words (`checkout.fastrr.*`), drawing nothing where the store doesn't offer it and saying why when Fastrr refuses the cart (a gift card, tax added on top or a delivery offer: the shopper uses the store's own checkout). Core's baseline checkout shows it above its steps, and every starting theme beside Checkout on the cart page and above the steps at checkout.
  
  Fastrr's webhook places the order a few seconds after the shopper lands on `/order/{id}/`, so `useOrder()` gains `awaitingOrder`: for a page reached from Fastrr (its `oid` parameter, or this tab having opened it for that cart) a missing order is asked again every 2.5 s for up to 90 s while `status` stays `loading`; the starting themes show "Confirming your order…" meanwhile (`order.confirming`, `order.confirmingLead`). A store's own theme needs no change: it shows its loading state while it waits.
  
  The store CSP takes `fastrr` among `payments`, adding Fastrr's host (`checkout-ui.shiprocket.com`; live only, no test host) to `script-src`, `style-src` and `frame-src`.
- 4dc69e4: A live page loads each catalogue picture at a size stored when the store was published, and a picture that fails to load is asked for again: from Cloudflare's resizer, then as the original. Before, a used-up Cloudflare limit left the picture blank. `Storefront` gains an optional `photoBase`. Cloudflare is asked for three sizes of a picture, where it was six. No theme changes.

## 4.1.0

### Minor Changes

- 908f133: A market's own path (`/uk`) opens the shop in that market (#1953). `marketPathAt` finds the path a live page was opened under and `setMarketPath` sets it: `storedShopState` then names the market to the Shop API, and `Link`, the sealed breadcrumbs, the search box, `navigate()` and the payment return address keep the path, while `useLocation()` reads the page's path without it. Off a market's path nothing changes.
- cb43729: The sealed "Powered by" line shows the Shopevy mark before "Powered by Shopevy" (never beside another name), the studio's edit-hover ring takes the Shopevy ink (`#121226`), and the package description names Shopevy.
- 75226dd: Core is published as `@shopevy/storefront-core`, since the GitHub organisation is now `shopevy` and its registry no longer takes `@dripfunnel/storefront-core` (#1996). A theme importing `@dripfunnel/storefront-core/theme` still validates and builds as the same module, and the 4.1.0 codemod renames those imports at a store's next upgrade, which also pins core under the new name in `package.json`. The build image is now `ghcr.io/shopevy/storefront-build`.

### Patch Changes

- 63b7ce4: The package is licensed under MIT, like the rest of the platform: it ships a `LICENSE` file and declares `"license": "MIT"`. No code changes.

## 4.0.0

### Major Changes

- 7b5c653: The customisation modal and the product page's block head a product's questions "Customisation" (`customise.heading`, `[part~=heading]`) when they are more than one plain list of options and a message (#1903): text, photo and file questions, required ones, pick limits and conditions show under that heading, each with its own label. A pick-one question is a dropdown under its label (`select`), "-- Please select --" first and each choice's extra in its text, so the Clear button goes; `customise.clear` and `customise.clearNamed` are replaced by `customise.select`, and a store that worded them in its own catalogue can drop them. A photo or file question shows a dashed square with + to pick one and each added file as its own square with ✕ (`add-file`, `file`, `remove`, `progress`). The modal's confirm button no longer shows white on white in a theme that sets no `--df-sealed-accent`: it is filled with the text colour. On the product page, `AddToCart` and `BuyNow` call `onDone` only when the add worked: the block already says why on its questions, so a theme no longer adds its own "couldn't add" line. A text or photo question's price sits beside its name ("Custom name +₹10.00") rather than in the character count or under the photo; `customise.countWithExtra` goes. `<LineAnswers>` draws each answer as plain blocks under its question rather than a `<dl>`, so a cart line's answer lines up with its question in every theme (the list keeps the theme's class and is a group named "Your choices"). The cart now takes other choices for a product already in it as a line of its own, so `customise.refused.ONE_LINE_PER_VERSION` goes. A product with just the options and the message looks as in 3.5.0.
  
  Major, because a store's look changes (docs/code/ARCHITECTURE.md §5): the release card adds these upgrade notes to
  `coreUpgradeNotes` (storefront ARCHITECTURE §7.1), with no codemods.
  
  - No bundled theme has to change: they place `<LineAnswers>` with a class and style none of its inner elements, and word
    none of the removed keys.
  - A store's own theme that styles `dl`, `dt` or `dd` inside `[data-df-line-answers]` should style its `div` rows
    instead (each row is a `div` holding the question's `div`, then the answer's).
  - A store whose content words `customise.clear`, `customise.clearNamed`, `customise.countWithExtra` or
    `customise.refused.ONE_LINE_PER_VERSION` can drop them; `customise.select` is the dropdown's first entry.
  - On the product page, `AddToCart` and `BuyNow` no longer call `onDone(false)` when the block refused the add, so a
    theme's own "couldn't add" line under the button stops showing for it.
  - The cart takes other choices for a version it holds as a line of their own, so a theme keys cart lines by `lineId`
    (every bundled theme does).
- a38e895: Every store's order page offers the shopper's GST/VAT invoice. Core 3.4.0 gave `useOrder().order.invoice` (#1864), but only 7 of the 31 starting themes showed it, and no store made before then got it. The new 4.0.0 entry of `coreUpgradeNotes` holds two codemods that every store below 4.0.0 gets at its next upgrade, whatever 3.x it is on. They add the invoice link before Keep shopping in an order view that still has the shipped actions, and `shop.order.invoice` to each language's `shop.json` in English, so the validator finds the key (a store in another language words it in its own); a file that already has them is left alone. The other 24 starting themes now ship the link too. Major, because every store's order page gains the link (docs/code/ARCHITECTURE.md §5), so the next release is 4.0.0 whatever else it carries. For the 4.0.0 release card: add this release's own notes to that entry rather than writing a second one.

### Patch Changes

- 895bee9: A store whose theme started before core 3.0.0 now gets four codemods on its cart view when it upgrades (#1914): `page.setQuantity(line.versionId, …)` and `page.remove(line.versionId)` pass `line.lineId`, and each row is keyed by `line.lineId ?? line.versionId`. Since #1903 a cart can hold two lines of one product with other answers, and a cart view that named only the version couldn't change or remove either of them. They sit in the 3.0.0 entry of `coreUpgradeNotes`, where line ids arrived, so a store below 3.0.0 gets them at its next upgrade. A theme that rewrote its cart view passes `line.lineId` itself, as the notes say.
  
  The 4.0.0 entry repeats the same four codemods, so a store already on 3.x with the old cart view gets them too. They change nothing on a second run, so a store that passed 3.0.0 after this release isn't changed twice.

## 3.5.0

### Minor Changes

- 8013aab: The customisation modal is redesigned (#1827): a header with the product's photo, "Customise before adding" over its name and ✕ to close; each choice a card with the checkbox or radio, the option's photo, its name and its price on the right ("+₹49", bold once picked), outlined in `--df-sealed-accent` when picked; "Optional" or "Required" at the right of each heading; and a footer strip with the total beside Cancel and a filled confirm button. The total shows a skeleton until each change's quote arrives. A product set up with the store portal's Customisation (one optional list of options and a message) is headed "Customisation" and "Message", from the new `customise.heading` and `customise.note` words, without "Pick up to"; any other product's questions keep their own labels. When the merchant chooses "On the product page", `AddToCart` draws the same options in a faint box above itself and both `AddToCart` and `BuyNow` add with them, with no modal; `useProduct` gives `customiseDisplay` (`MODAL` or `PRODUCT_PAGE`). Option photos load in the studio preview and are resized on the live site. Every word 3.4 had keeps its key and meaning: `customise.title` and `customise.editTitle` name the dialog, and the new counter reads from the new `customise.count` and `customise.countWithExtra`. Themes need no change.
- 3952fd9: A `replace` codemod takes an optional `unless`: a file that already holds that text is left alone (#1890). The 2.0.0 codemods use it to add `--animate-shimmer` and its keyframes to a `theme.css` whose last token the merchant changed, so the skeleton classes they add pass the validator.

### Patch Changes

- The 0.14.0 codemods also import `SizeChart` into a product page from core 0.2.0, whose imports hold no `RichText`, so its starting themes upgrade and pass the validator (#1897).
- 83e781f: The validator's claim rules (`content/price`, `content/scarcity`, `content/rating`) no longer read what isn't wording (#1884): a string the class rules judge (a `className`, a `clsx()` argument, anything `inClassPosition` recognises), `<ThemeImage src>` naming one of the theme's own images, and the group references `$1` to `$9`, `$&` and the like in the replacement of `.replace()` / `.replaceAll()`. So `top-0 left-0`, `basis-1/2 sm:basis-1/5`, `src="poster-bestseller.webp"` and `'+91 $1 $2'` pass, while "Only 2 left", "4.8 stars", "₹999", a literal `'$499'` replacement and an image's name written anywhere but its `src` are still refused. A nested element's attribute is judged once, as its own. Themes need no change.
- d912bc9: The 3.0.0 codemods upgrade a theme from core 0.13.0 or 0.14.0 so that it passes the validator (#1883). The sign-in link's `shop.account.anotherEmail` and `anotherNumber` are added to that theme's `content/*/shop.json`. A product grid keeps working when its imports list other names, or when it keeps its own Load more button that reads `shop.listing.more`.

## 3.4.0

### Minor Changes

- 629b289: A saved address can carry a label: `SavedAddress.label` is `{ kind: 'home' | 'work' | 'other', name }` or null, and `useAccount().saveAddress` takes an optional `label` (a name only with `other`, up to `addressLabelMax`, 24 characters; otherwise `label: 'invalid'` among the problems, before anything is asked). Left out, an edit keeps the label the address has, so `makeDefault` and checkout's "Save this address to my account" leave labels alone. Needs the Shop API's `ShopSavedAddress.label` (#1801). Themes need no change until they show it.
- b70bc50: The baseline checkout names the provider on Razorpay and Cashfree, "Razorpay - UPI, cards and netbanking", so a store with both shows two options that can be told apart (#1850). Two new messages, `checkout.method.razorpay` and `checkout.method.cashfree`; nothing is removed and no signature changes. Minor, not major: only the fallback checkout core draws changes, and a store's own theme checkout keeps its label until its content gains `shop.checkout.methods.razorpay` and `.cashfree`.
- c9a0b50: `useOrder().order.cardPayment` carries the provider and its transaction id for a captured Razorpay or Cashfree payment (#1858). The baseline order page shows them under "Payment" with a new `shop.order.transactionId` label; a theme's own order page needs the same change to show it. Nothing existing changes, and orders paid before it show nothing.
- e8e9482: Shoppers' GST/VAT invoices. `useOrder()`'s order gains `invoice` (`{ number, url }`, null until it is issued moments after the order is confirmed): a signed link to the PDF that works for an hour, which a theme shows as a download. Checkout gains an optional business GSTIN for India stores: `useCheckout()` adds `businessAllowed`, `saveContact` takes `business` (`{ name, taxId }`, null to remove it, left out to keep it) and answers `businessName` and `taxId` problems, the cart carries `business`, and `gstinOf` checks a GSTIN's format. `BaselineCheckout` shows the GSTIN fields. Existing themes keep working unchanged; the starting themes add the invoice button and the GSTIN fields.

### Patch Changes

- 1f89c60: Test only, no change to any export or behaviour: the listing-origin test waits for `useCollection` to save the listing before reading it, so a busy test runner no longer fails it (#1816).
- 9f03a8f: `useProduct`'s `photos` puts the chosen version's photo first when several versions share it (pink in two sizes showing one pink photo), as documented; before, a shared photo was nobody's and the main photo stayed (#1820). It reads the Shop API's `ShopPhoto.versionIds`, and falls back to `versionId` for an answer without it. No export or type changes; themes need no change.
- df22a35: A theme can use what the validator already allows without the build refusing it (#1869). A `lucide-react` icon held in a variable, as `const steps = [{ icon: Truck }]` and then `<Icon />`, is a component, not a tag: the validator now reads lucide's types, so it no longer refuses it as `(a tag held in a variable)`. Fonts listed in `theme.css`'s `--google-fonts` build: the build image's bundler leaves core's Google Fonts `@import` for the browser instead of refusing it. Themes need no change.

## 3.3.0

### Minor Changes

- b9894e3: The consent banner and Cookie settings show only once a tracker has started on the page (#1782): `createAnalytics` with at least one provider, or `reportVitals`. A store that runs none (every store today) no longer asks shoppers about cookies it never sets, live or in preview. Both stay placed, closed, so themes need no change; once a tracker starts, they ask as before.
- 18c7452: A product page knows the listing the shopper opened it from (#1764). `useProduct()` returns `listing`: `{ href, name }` for a product opened from a collection or from All products (`name` is null there: the theme words it), and `null` from anywhere else, on a reload and when the page is opened directly. Nothing about the product's address changes. The starting themes put it between Home and the product in the breadcrumb, All products from `shop.collection.all`; a theme that doesn't read `listing` keeps "Home / product" as before.

## 3.2.0

### Minor Changes

- 26fd4c7: A password `TextField` shows and hides what was typed (#1731). Give it `showLabel` and `hideLabel` (the theme's "Show password" and "Hide password") and a button with an eye icon appears inside the box, on the right; the password starts hidden. Without the two words the field is as before. The starting themes pass them on Create an account, Sign in and Reset password.
- c084992: What every starting theme draws is core's, so a new theme gets it without copying (#1769). New in `./theme`: `OptionPicker` (a product's options as buttons; a value out of stock with the other choices made stays focusable and announced "{value}, out of stock" but can't be chosen, with an "Out of stock" note), `FaqList` and `faqGroups` (an FAQ's text from content as disclosures), `TextBlocks` (headings, lists and paragraphs from content text, for policies), `useCollectionProducts` (a collection card's first products) and `useMenuGroups` (the menu's items that have children). `SearchField` goes to the Search page by itself when given no `onSearch`. Each is unstyled and takes the theme's classes; no theme has to change.

## 3.1.0

### Minor Changes

- be0fcce: The cart lists the offers a shopper can use on it (#1698). `useAvailableOffers()` returns `{ status, offers, applying, refused, apply, retry }`: each offer is `{ name, code, saves, savesText }`, best first, at most five, only a shared code this cart qualifies for now and gains from (who an offer is for, its limits and what it combines with decide, exactly as when the shopper types the code), and never one already on the cart; `apply(code)` applies it as typing it would. Nothing is priced in the browser. The API looks only at the store's 50 newest shared codes, so in a store with more, an older code is never listed. The starting themes show the list in the cart's Summary card above the Discount code field, and ship `shop.cart.offers.*`; an existing store shows it only when its theme is updated.

### Patch Changes

- 966abcc: The order summary lists Delivery above the discounts (#1679). A "Free delivery" saving was shown before the "Delivery" charge it removes; the summary of the cart page, the checkout and a placed order now reads Subtotal, Delivery, each discount, Tax, Total. The wording, amounts and total are as before. No change to the package's API or to any theme. This is a patch by an explicit, intentional exception to docs/code/ARCHITECTURE.md §5 (the row order is a look in every store, but the change is backward-compatible), confirmed on #1679 and #1715 on 2026-11-25.

## 3.0.0

### Major Changes

- bce8a69: The address form (checkout and My addresses) shows its map with the form, above the fields, when the store has a map key (#1615). There is no "Pin on map" button any more: a search box above the map lists matching places, and a pin dropped, nudged or chosen sets the point and fills Address, City, State and Postal code (and the country, when the shop sells there), never Name, Phone or Apartment. A new address with nothing to go on opens the map where the browser says the shopper is. The fields follow the warehouse form: Name, Address, Apartment, City, State and PIN code, then Country below PIN code, then Phone. Required fields show the `address.requiredMark` (`*`) after the label and carry `aria-required`, and `TextField` takes `required` and `requiredMark`. The map's message keys `address.map.open`, `move`, `confirm`, `cancel`, `close`, `hide`, `finding` and `remove` are gone (the pin can be moved, not cleared); `address.map.search`, `searchPlaceholder`, `suggestions`, `searchNone`, `searchUnavailable` and `unpinned`, and `address.requiredMark`, are new. Major because every live store's address form changes (docs/code/ARCHITECTURE.md §5), so it reaches a store at its merchant's next publish. A theme that styled the old button or its dialog (`.field > button`, `[role=dialog]`) finds those rules matching nothing; the Classic theme's are removed here, and the map draws in core's own look otherwise. No other theme file has to change; its upgrade note is for the release card to add (storefront ARCHITECTURE §7.1).

### Minor Changes

- 1878dba: The link under the code box on Create an account, Sign in and Forgot password follows the store's sign-in setting (#1566): "Use another email" for email only, "Use another number" for a mobile number only, and "Use another email or number" for both. The starting themes' sign-in views pick the text from `useSignIn().ways`, and each ships `shop.account.anotherEmail`. Existing stores get it through the upgrade's codemods in 3.0.0 (a theme that changed the view, or that has other languages, follows the upgrade notes).
- f955491: A line with answers to the product's questions can change quantity and be removed (#1641). Its **+**, **−** and **Remove** were refused by the engine, which finds a version's line without answers unless it is given the line's id, so the cart said "That change didn't go through". `useCart()`'s `setQuantity(versionId, quantity, lineId?)` and `remove(versionId, lineId?)` now send the line's id. A theme that names no line, such as an existing store's cart view, gets it from core when the version has only that one line and it has answers; two lines of one version are told apart only by a `lineId`, so a theme should pass `line.lineId` and key its lines by it, as the starting themes now do. The optimistic change touches only the line named. The starting themes also place **Edit** at the left under the answer, through a new `edit` class, where it sat across the whole column; an existing store gets that only when its theme is updated.
- 12cfc6a: The "Before you add" window no longer adds its own "None" to an optional pick-one question (#1572). Only the merchant's choices show, with none picked at first, so a question with its own "No, thanks" no longer offers two ways of saying no. Once a choice is picked, a "Clear" button (named "Clear: " and the question) goes back to no answer; required and multi-pick questions are unchanged. The message `customise.none` is replaced by `customise.clear` and `customise.clearNamed`; a store that worded `customise.none` in its own catalogue can drop it. No change to the package's API.
- 1deec03: The upgrade brings scroll-loading lists to existing stores (#1570). The release notes gain codemods that rewrite the starting themes' Account › Orders and Blog views, which asked for a "Load more" click, so the next page loads as the end of the list nears the screen, with a "Loading more…" line, a Try again after a failure and the number shown announced, and that turn the "Load more" button of a product grid from before core 0.12.0 into the scroll-loading one. For a theme that changed those views the notes give the migration agent the steps. No change to the package's API: the themes call `useLoadOnScroll` with `useOrders()` and `useBlog()`'s own `loadMore`, `more`, `loadingMore` and `loadMoreFailed`.
- 218d468: A live page shows a thin loading bar at the top while it checks the shop for newer content (#1578). A live page starts from the answers saved at the last Publish and asks the Shop API again, so a change made since (a product's A+ content, a price, a photo) used to appear a moment later with no sign it was coming. `PrefilledProvider` now draws the bar while any pre-filled answer is being asked again, marks the page `aria-busy`, names the bar "Checking for updates" (`refresh.checking`) and stops its animation under reduced motion. It goes away when the newer answers arrive or a check fails, and the page keeps what it shows. The header menu (#1481), the preview, the studio and a question the build had no answer for are unchanged. Core draws it, so every theme and every existing store gets it with the upgrade, with no theme change.
- b421f6c: A shopper's order gives where it is delivered and its courier parcels (#1691). `useOrder()`'s `order` gains `shippingAddress` (null for a pickup or a digital order) and `shipments`: each parcel with a tracking number, as `{ courier, number, url }`, oldest first, with `url` null where the courier gives no tracking page. Both are optional on `Order`, so a theme that builds one needs no change. The starting themes' order view shows each parcel as "{courier} · tracking {number}", the number linked to its tracking page, and ships `shop.order.shipment` and `shop.order.shipmentNoCourier`; an existing store shows it only when its theme is updated.

### Patch Changes

- dc31e1c: The checkout's **Phone for delivery** is required (#1584). It no longer says "Optional"; leaving it empty stops **Continue** on the field with "Add a phone number for delivery." (`address.phoneRequired`), and the field takes focus. A wrong number still shows "Check the country code and the number." A saved address without a phone asks for one before checkout goes on. The Shop API refuses a delivery address without a phone too. Themes need no change.
- 98e0a11: The sealed order summary shows the flat delivery price from checkout's first step (#1521). Core's code is unchanged: it already shows the cart's `shipping`, "Free" at zero, and "Next step" only when the cart has none. What changed is the engine, which now carries a switched-on flat rate as the cart's delivery price before an address, so a theme needs no update. A test now covers the three cases.
- 52a00ba: The checkout's order summary keeps each line's picture inside its 56 by 70 box (#1669). A wide picture was painted at full width around the box, over the product's name and past the card's left padding, because core's locked `overflow: visible` on every sealed part cancelled the browser's clipping of a picture; the picture's rule now clips it. No change to the package's API or to any theme.

## 2.0.0

### Major Changes

- 48d987e: The upgrade brings the starting themes' loading skeletons to existing stores (#1598). The release notes gain codemods that rewrite each loading block of a Baseline, Classic or category theme still holding the shipped markup (cart, checkout, order, account, orders, wishlist, product, collection title, blog, content and the "Loading more products" line) into grey blocks shaped like the loaded page, with a band of the page colour sweeping across them every 1.6 seconds, and add the skeleton classes and the `shimmer` keyframes to the theme's styles (`theme.css`; Classic: its shop and product styles). Core's reduced-motion rule leaves the blocks plain, and a theme that draws its own loading states is left as it is. No change to the package's behaviour or API. Major because every store's look changes (docs/code/ARCHITECTURE.md §5), so it reaches a live store at its merchant's next publish. It replaces the two patch changesets #1599 and #1603 added.
- 8e098d8: The sign-in, create-account and reset-password pages can draw their form once (#1490). `useSignIn()` now returns `waysKnown`: false from the first draw of a live page until the Shop API has answered which ways the store signs shoppers in by, true after, at once on a preview (which never asks), and when the store can't be asked (`ways` is then email only, so no page waits for ever). A theme draws only its heading while it is false, so the tabs and fields appear once, from the store's setting, instead of an email form first and the Mobile number tab or form popping in afterwards.
  
  `ways` is unchanged (email only until the answer, both on a preview), so a theme that doesn't read `waysKnown` draws as it always did. This is a major (docs/code/ARCHITECTURE.md §5) because the upgrade codemods change what a store's sign-in pages draw while they load; a major reaches a live store at its merchant's next publish, not in the upgrade bot's waves (storefront ARCHITECTURE §7).
  
  The Classic, Baseline, Beauty, Electronics, Fashion, Grocery, Home and Jewelry themes read it. Upgrade notes (`coreUpgradeNotes`, numbered 2.0.0 until its release card renumbers it): codemods add the check to the shipped sign-in view of a store made from any of them; a theme that changed that view places `if (!s.waysKnown) return <section><h1>{title}</h1></section>` after its preview check itself. Market has no sign-in view.

### Minor Changes

- c297994: A theme can now tell that Add to cart is working (#1292). `<AddToCart>` and `<BuyNow>` accept a function as their children, which gets `{ busy }` (true from the press until the engine answers), and their button carries `aria-busy` while busy, so a theme can show "Adding…", for example `<AddToCart versionId={id}>{({ busy }) => (busy ? t('shop.product.adding') : t('shop.product.add'))}</AddToCart>`. Nothing else about the buttons changes: they are disabled while busy as before, and a plain child works as it did. This is a minor (docs/code/ARCHITECTURE.md §5): new behaviour, backward-compatible, no theme has to change.
  
  The starting Classic theme uses it, with a spinner that is not drawn under reduced motion (the words say it) and its words in `content/en/shop.json` (`shop.product.adding`); a store made before this keeps its button as it is, since an upgrade changes a theme file only through a codemod and this card has none.
- 2a571fc: `storeCsp` takes a fourth argument, `fonts`, and names Google's font hosts (fonts.googleapis.com and fonts.gstatic.com) only when it is true, so a store whose theme lists no Google font keeps them out of its CSP. The guard exports `fontsIn`, which reads the families listed in `theme.css`. The default is false; a caller building a CSP for a theme that lists fonts passes `fontsIn(themeCss).length > 0`.
- 7f87d08: The validator lets a theme do more of what a designer asks (2026-11-12): words and numbers may be written in the code as well as in content files, while every literal text in the code is now checked for invented prices, stock, urgency, ratings and countdowns exactly as content is; any CSS or motion property may animate (motion's values still written out); more elements and attributes (`label`, `code`, `pre`, `progress`, `meter`, SVG text, masks, clip paths and filters); `lucide-react` icons; Google Fonts listed in `theme.css`'s `@theme { --google-fonts: 'Bebas Neue'; }`, with the CSP letting fonts.googleapis.com and fonts.gstatic.com load; and the page budgets rise to 200 KB of JavaScript and 120 KB of CSS, gzipped. The rule ids `code/text-in-string`, `jsx/text-literal` and `css/animated-property` no longer exist. A theme that passed before still passes; no code change is needed. Loading Google Fonts sends each shopper's IP address to Google, so a store that lists fonts may need to disclose it.
- dd3e57b: The Size chart window has a cm | in switch (#1571). It opens in the unit the merchant saved the chart in, and the shopper can switch to the other, both ways. Lengths and ranges convert cm ↔ in (× or ÷ 2.54, rounded to one decimal); a weight column (a name that says weight, kg or lb) converts kg ↔ lb (× or ÷ 2.2046) and its name follows ("Baby weight (kg)" ↔ "Baby weight (lb)"). Sizes, size systems and words stay as typed, the line under the table follows the switch, and switching back gives the merchant's own numbers. The window shows no switch for a chart whose unit isn't `cm` or `in`.
  
  New messages `sizeChart.switch`, `sizeChart.switch.cm` and `sizeChart.switch.in`. This is a minor (docs/code/ARCHITECTURE.md §5): new behaviour inside a core component, backward-compatible, no theme has to change.
- 7f87d08: The studio frame now tells the portal when a section of the theme throws (`df-studio:problem` with the section's name, never the error), so the studio can say the page couldn't show instead of leaving a blank preview. Each catch is posted, a repeat after a hot reload too. Nothing changes on a live or preview site, and no code change is needed in a theme.

### Patch Changes

- 8cead5c: Dependencies only (#1511). `zod` is raised to `^4.6.7`, which fixes a high-severity advisory in the range below `4.6.6`. The storefront template's `next` pin goes from `^16.3.6` to `^16.4.6`, which fixes 2 critical advisories (remote code execution in the image optimizer and in `use cache`) and 2 high ones; a store repo picks it up through the upgrade bot with this release. No change to the package's behaviour or API.
- fb58e39: The 2.0.1 upgrade note's text drops escapes lint rejects (#1598); the note reads the same. No change to the package's behaviour or API.

## 1.0.0

### Major Changes

- 5b5596b: A cart with an age-restricted product now asks "Before you order: please confirm you're 18 or over." at Review (#1443). New sealed `<AgeConfirmation needed checked onChange t />` (part `age`); `useCheckout()` gains `needsAgeConfirmation`, `ageConfirmed` and `confirmAge`, and `<PlaceOrder>` stays disabled, and `place()` sends nothing, until the box is ticked. The baseline checkout places it. A theme that doesn't place `<AgeConfirmation>` still gets the box: `<PlaceOrder>` draws it just above the button, so no store's checkout is locked out.
  
  To choose where it sits, a theme places `<AgeConfirmation needed={c.needsAgeConfirmation} checked={c.ageConfirmed} onChange={c.confirmAge} t={t} />` above its `<PlaceOrder>`; it renders nothing for a cart without an age-restricted product. Classic does this.
  
  This is a major (docs/code/ARCHITECTURE.md §5): a new box appears in every store's checkout for such a cart, and `<PlaceOrder>` is disabled until it is ticked, which changes a hook's documented behaviour and the stores' look. No store is locked out, since `<PlaceOrder>` draws the box for a theme that doesn't place it, but it reaches stores with these upgrade notes at the merchant's next publish.
- 7390a31: A live page's header menu no longer changes after the page has loaded (#1481). `useMenu()` keeps the menu the page was built with and does not ask the Shop API for another (`useShopData` gains the `keepBuilt` option behind it), so a header shows the same menu from its first paint and on every reload; a menu change reaches the live site with the next publish. The preview and the studio still load the current menu.
  
  The Classic and Baseline themes now always draw their fixed links around the merchant's menu items. Classic's header is Home, Shop all, the items (or every collection while there are none), About and Contact; before, the merchant's first menu item replaced Shop all, About and Contact. Baseline always draws Shop, then the items, About and Contact. The phone menu draws the same links.
  
  This is a major (docs/code/ARCHITECTURE.md §5): a hook's documented behaviour changes and the header of every Classic and Baseline store changes. Upgrade notes (`coreUpgradeNotes`, numbered 0.14.1 until its release card renumbers it): codemods rewrite the header of a Classic or Baseline theme that still has the shipped markup, at the merchant's next publish; a theme that draws its own header places the fixed links around `menu.items` itself and draws nothing that depends on the menu changing after load. Market draws no merchant menu and does not change.
- 146ce4a: The sealed `<Price>` no longer puts the word "Was" before the crossed-out compare-at price (#1357): it shows the old price struck through on its own, with no text for screen readers either. This changes how every store's price looks, so it is a major.
  
  Upgrade notes: no code change is needed. A theme that styles `::part(was)` keeps working; a theme or visual test that expects the text "Was {price}" next to the old price must drop it. The `price.was` message stays but is no longer used.
- 9273f5b: A product whose version has Track stock off no longer says "In stock" on the live site (#1278): the starting themes (baseline, classic, market) show the stock line only when `useProduct().stock.available` is a number, which core already gives (null for an untracked version). `@dripfunnel/storefront-core` itself does not change; this entry carries the theme edit to stores that already have their own copy of a starting theme. A store's look changes (a line disappears for an untracked version), so it is a major, and it reaches a store at its merchant's next publish, with the release it rides in.
  
  Upgrade notes, for the release card's `coreUpgradeNotes` entry: in `src/theme/pages/ProductPage.tsx`, show the stock `<p role="status">` only when an option is still to choose or the chosen version's stock is tracked. This `replace` codemod makes that edit in a theme still holding a starting theme's text (it changes nothing in a file whose text differs; the migration agent gets the note instead). The new starting themes read exactly as the replacement does.
  
  ```
  kind: replace
  paths: ['src/theme/pages/ProductPage.tsx']
  find:
              <p className={styles.stock} role="status">
                {firstMissing ? t('shop.product.choose', { option: firstMissing.name }) : page.stock?.inStock ? t('shop.product.inStock') : t('shop.product.outOfStock')}
              </p>
  replace:
              {firstMissing || typeof page.stock?.available === 'number' ? (
                <p className={styles.stock} role="status">
                  {firstMissing ? t('shop.product.choose', { option: firstMissing.name }) : page.stock?.inStock ? t('shop.product.inStock') : t('shop.product.outOfStock')}
                </p>
              ) : null}
  ```

### Minor Changes

- 8d04b08: A signed-in shopper can add or change their mobile number on Account › Your details, proved by a text code at the new number (#1404). `useAccount()` gains `phoneAllowed` (the shop signs in by mobile), `phoneCodeFor` (the number a code was sent to), `sendPhoneCode(to)`, `confirmPhone(code)` and `cancelPhone()`; a refusal shows as `error` with `of: 'phone'` (`CODE_REFUSED`, `RATE_LIMITED`, `METHOD_OFF`, …). The account keeps its old number until the code is proved, and a number another account holds is refused as a wrong code is. The baseline and Classic themes draw the control; a theme that doesn't keeps showing the number it has, and nothing breaks.
- 9335c89: A product whose versions differ in price now gives a theme its highest price (#1330): `ProductCard`, `Product` and `ProductPage` gain `maxPrice` (null when the prices are equal, and on the page once a version is chosen), and the sealed `<Price>` takes an optional `to` that draws "{lowest} – {highest}" with one tax label and no compare-at price. `from` stays as it was; a theme that doesn't pass `to` looks exactly the same.
- d04123f: A product's published A+ content (#1351): `useProduct().product.story` holds its modules in the merchant's order (banner, image and text, features, comparison, gallery, in the box, specifications, brand story, FAQ, video; a kind core doesn't know is left out), and `<ProductStory product={…} classes={…} />` from `./theme` draws them in a "More about this product" section, nothing when there are none. Optional: a theme that doesn't place it looks as before.

### Patch Changes

- 8c728a4: Buy now no longer adds a product again when the cart already holds it (#1359): it opens checkout with the line at the quantity it had, so Add to cart followed by Buy now gives one, not two. A gift card is still added each time. No code change is needed in a theme.
- 4e14432: The 0.14.0 upgrade's "Size chart" link codemod (#1462) also finds a Classic product page whose stock line is #1278's, shown only when there is stock to say, and puts the link under the options there too (#1532). It runs once in either markup; a theme that changed that markup still places `<SizeChart chart={product.sizeChart} />` itself.
- f06709c: The upgrade now puts the "Size chart" link under the options of a Classic product page that still has the shipped markup (#1462): the `coreUpgradeNotes` entry for 0.14.0 gains codemods that add `<SizeChart>` to `ProductPage.tsx` and its `.sizeLink` style to `product.module.css`. A store made before 0.14.0 never had the link, because an upgrade changes a theme file only through a codemod. A theme that changed that markup places `<SizeChart chart={product.sizeChart} />` itself.
- 837a0f8: The order summary at checkout shows each line's picture in the studio's preview again (#1537). It asked for the picture at the shop's own address, which the studio frame can't reach without a cookie, so it showed as a broken image in every theme; it now addresses it under the frame's path, as `<Image>` does. Live sites and previews are unchanged.
- 9422c15: The 0.14.0 upgrade note's `<ThemeImage>` example now includes the required `ratio` (#1428).

## 0.14.0

### Minor Changes

- 3b116b4: A product's saved size chart now shows on its page (#1326). `useProduct().product.sizeChart` carries the chart the Shop API returns (name, unit, measurements and a row of values per size), or null when the product has none. The new `<SizeChart>` (`ui/headless`) draws a "Size chart" link and, once chosen, the table in a modal `<dialog>` that closes on Escape and returns focus to the link. Core styles the modal from the `--df-sealed-*` tokens and loads it on the first click; the theme styles only the link. The starting themes place it under the options.
- 93ef5bc: A store repo's theme may hold its own images (#1405): PNG, JPEG and WebP in `src/theme/media/`, at most 2 MB each, 100 images and 20 MB in all, which don't count toward the code caps. The validator reads each image's type from its bytes and checks its structure, and refuses with its own rule a wrong name, an SVG or video, a type its name doesn't say, a damaged file, a side over 10,000 px and each cap.
  
  `ThemeImage` (from `./theme`) draws one by its file name, `<ThemeImage src="haldi-home.webp" alt={t('…')} ratio={1.5} />`, and CSS names one as `url(media/haldi-home.webp)`; the validator refuses a name with no image (`jsx/theme-image-not-found`, `css/media-not-found`). Whatever boots the theme gives the addresses through `ThemeMediaProvider`. `pnpm check` reads images from disk. A live page's `img-src` now allows the asset host, where a stylesheet's images are.
  
  The AI studio can't add, change or remove these images. Every addition is optional; no theme has to change.

## 0.13.0

### Minor Changes

- b836701: Products can ask the shopper questions before buying (#1372). `AddToCart` and `BuyNow` open a sealed customisation modal, a `<dialog>` in the top layer, for a product with questions: every question type, its rules and conditions, uploads with progress, and a live total from the Shop API. A product without questions adds as before, and the modal's code loads only when needed. Cart lines carry their answers, and the new `<LineAnswers>` and `<EditAnswers>` show them and reopen the modal filled in. The order summary at review lists them. See the 0.13.0 upgrade note.
- 0f14549: The page weight budget the gate checks at publish is 1,200 KB on a phone for now, up from 1,024 KB, so pages that the price filter and the customisation modal pushed just over 1 MB pass again (#1395). Every page that passed still passes; #1396 brings pages back under 1 MB and the budget back to 1,024 KB.

### Patch Changes

- 816c7df: `<PriceRange>` loads in its own chunk, fetched by the first page that shows it, so pages without a listing no longer download it and stay inside the 1 MB page budget. Its props are unchanged; built HTML has no slider until it loads, and a chunk that fails to arrive leaves the filter out rather than breaking the page.

## 0.12.0

### Minor Changes

- 455ad4a: A listing filters by price and loads on scroll. `useListing` adds `priceBounds` (the listing's lowest and highest price shown, before its filters), `priceRange` and `setPriceRange({ min, max })` (minor units, either end open, kept in the address as `price=min-max-CUR` and ignored in another currency), and `clear` also drops the range. `<PriceRange>` draws the price filter, a two-thumb slider over round prices with a lowest and highest choice under it, styled through `className` and `parts`. `useLoadOnScroll(listing)` gives a ref for an element after the grid; the next page loads as it nears the screen and stops at a page that failed, for the theme's retry. Themes that use none of them keep today's behaviour.

### Patch Changes

- 26cf020: A store repo's `next dev` shows each catalogue picture and checkout summary photo at its original address instead of through Cloudflare's `/cdn-cgi/image/` resizer, which only the live host has, so pictures no longer fail to load on localhost. Live and preview pages are unchanged.
- f045cda: A click on a sealed breadcrumb inside the studio's frame stays under the frame's session path, as a store link already does, instead of leaving it for the preview host, which showed "This preview has closed". Live and preview pages and modified clicks are unchanged.

## 0.11.0

### Minor Changes

- 766f801: `useCheckout` lets a signed-in shopper keep their delivery address: `canKeepAddress` says whether they may, and `saveAddress(address, true)` also saves it to their account (the default when they have none) unless it holds that place already. A refusal, such as the 20-address limit, never holds up checkout. The baseline checkout shows "Save this address to my account", ticked. Themes that pass nothing keep today's behaviour.

## 0.10.0

### Minor Changes

- 5358fe6: Adds `useProducts({ sort: 'best-selling' })`, the store's best sellers by units sold over the last 90 days as the platform ranks them hourly, and `useOffers()`, the store's automatic offers on now (name, description, end, and the products or collections they apply to; never a discount code), each dropped the moment it ends. A listing's own sorts (`SortKey`) are unchanged. The catalogue snapshot's offline client answers both.
- 80a5ddc: Adds `useWishlist`: the signed-in shopper's wishlist for the heart beside Add to cart, a header count and a Wishlist page (`count`, kept in step across every place a page uses it), with the product to add remembered across sign-in, and the option chosen kept on the device so the Wishlist page can add it to the cart. Adds the optional `accountWishlist` route (`/account/wishlist/`), which a theme may map and need not.
- 2aa0aff: `AddToCart` and `BuyNow` stay disabled until the engine answers, so pressing again no longer adds the version twice. `Link` takes a `ref`, so a theme can move focus to it.
- cc16a0a: Themes may animate more (#1245). The validator lets through motion's `useScroll`, `stagger`, `animate` and `useAnimate` (in `components/interactive/` only, as before), with `animate` taking only the component's own element, a ref's `current`, `useAnimate`'s `scope.current` or a motion value: a selector string, a list or a value typed `any` is refused under the new rule `code/animate-target`. Besides transform, opacity, filter and colours, CSS Modules, `theme.css` keyframes, Tailwind classes and motion may now animate `background-position`, `background-size`, `box-shadow`, `text-shadow`, `clip-path`, `mask-position`, `mask-size` and `stroke-dashoffset` (motion's `pathLength` and `pathOffset` too), and CSS scroll-driven animation (`animation-timeline` with `scroll()` and `view()`, `scroll-timeline`, `view-timeline`, `animation-range`). Width, height, top, left, right, bottom, inset, margin, padding, gap, font-size, line-height, letter-spacing and grid tracks stay refused, and the message says to use transform or `clip-path` instead.
  
  Core now keeps reduced motion itself. `@dripfunnel/storefront-core/motion` is motion with core's rule (every motion animation ends at once, `useScroll` holds still, `useSpring` follows its source at once while the shopper asks for less motion); the sandbox serves it as `motion` and `motion/react`, and core takes `motion` as an optional peer dependency. `themeStylesheet` now always returns CSS, starting with `reducedMotionCss` (exported from `./guard`), the first layer, which ends every CSS animation, scroll timeline and transition at its last frame under `prefers-reduced-motion`; a store on CSS Modules alone gets that rule and no Tailwind.
  
  Upgrade notes: no theme has to change and no codemod runs; every theme that passed still passes. A theme's own `@media (prefers-reduced-motion: reduce)` rules keep working and may stay, though core's rule now covers them. Under reduced motion a CSS animation shows its last frame, so a reveal whose element starts hidden and ends shown (`animation-fill-mode: both` or `forwards`) is shown at once.
- 5228473: A product's picture comes only from its own photos (#1244). The validator refuses, under the new rule `jsx/product-image` with the file and line, a `<MerchantImage>` inside the render of one product from core's hooks (a function given a `ProductCard` or `Product`, such as a `products.map` callback or a component with a `product` prop), whether written there, under another name, or drawn by a theme component or value used there; and a CSS Module class used there whose rule draws a `url()`, directly or through a custom property holding one. A `<MerchantImage>` beside a product grid, a hero or a banner is unchanged, and so is core's `<Image image={product.photo}>`.
  
  Every shipped theme passes unchanged; a theme that drew a store picture inside a product card is refused until it shows the product's own photo there.
- 1262842: `<RichText html className>` shows a product's description with its paragraphs, bold and italic text, lists and links, and a theme places it where it printed `product.description` before; the description now carries the engine's formatting as HTML, which a `<p>` would show as text. `textOfRichText` gives the same words as plain text, and core's `<head>` and structured data use it for a product with no search description of its own.
- 5748a5f: The studio frame's hot reload swaps the bundle's stylesheets too (#1240). A bundle notice may name its stylesheets (`css`), which `connectHotReload` loads before the new theme modules render, so classes a change adds are styled at once; a notice with `only: 'stylesheet'` changed no script, and only the stylesheets are swapped while the page runs that entry (`HotReloadOptions.shown` names the one it booted with), keeping the page, its state and the scroll. `HotReloadOptions.stylesheets` replaces how they are swapped (by default each new `<link>` loads before the old ones leave). A notice without `css` reloads the modules as before.
  
  Upgrade notes: no theme changes and no codemod runs; the hot reload is core's own runtime in the studio frame.
- 9640ecf: Themes may be styled with Tailwind v4 (#1239). Core pins `tailwindcss` 4.3.3 and adds `validateTheme`, the validator with the class rules: every class a theme's code writes is checked, arbitrary values may hold no `url(`, `@import`, address or escape, and what Tailwind writes for a class is held to the CSS rules (its own element only, z-index, transitions, no words). A theme's tokens go in `src/theme/styles/theme.css` as `@theme` values, a new theme path; `themeStylesheet` builds a theme's classes for the bundle (`readThemeStyling` reads them from a repo), `themeCssPath` names the file, and `@dripfunnel/storefront-core/postcss` is the PostCSS plugin a store repo's locked Next.js build uses to build the same classes. `--tw-content` holding words is refused in a CSS Module too. `validateChange` is unchanged.
  
  Upgrade notes: no theme has to change and no codemod runs. A theme of CSS Modules writes no class, so it validates and bundles exactly as before; to restyle a part with classes, write Tailwind classes in `className` or `clsx`, and its tokens in `src/theme/styles/theme.css`. `@apply` stays refused. The security fallback (`baselineWithOwn`) carries a store's `--ink` or `--heading-font` into a Tailwind baseline's `--color-ink` or `--font-heading`.

### Patch Changes

- 985a682: A click on a store link inside the studio's frame stays under the frame's session path instead of leaving it for the preview host, which refused it. Live and preview pages, modified clicks and other hosts are unchanged. `navigate()` now keeps a `#fragment` out of the page path and scrolls to it, so an in-page link works in the frame.

## 0.9.0

### Minor Changes

- bcca16f: `seoFor` adds Twitter cards, `og:locale`, `og:image:alt`, hreflang alternates, WebSite with SearchAction on the home page, ItemList for a collection's products, the store's social profiles on Organization, and a product's description and every photo. The head keeps Twitter's title, description and image in step in the browser.

## 0.8.2

### Patch Changes

- d44776c: `useSignIn` counts the shop as email only until its sign-in options answer, instead of both ways (#1173), so a store that allows email only no longer shows a "Mobile number" tab that disappears after a moment. A preview still shows both ways. Nothing changes for themes.
- 97eefe1: The checkout order summary shows each line's picture as a 320 px resized copy on the live site instead of the original file (#1168). Previews and the studio still show the original. Nothing changes for themes.

## 0.8.1

### Patch Changes

- a647a2d: Nothing changes for themes or the published package (#1152). Core's own tests get 20 s each and testing-library's `waitFor` 5 s, so a loaded CI runner no longer times out the baseline checkout and listing tests.
- d523ecf: Nothing changes for themes or the published package (#1152). A listing test switches collection in place, so it no longer depends on how a test DOM emulates a whole-page load.
- 0dcab3e: No theme has to change. `PhoneField`'s country list no longer re-renders on every keystroke in the form around it, so a checkout with two phone fields stays quick.

## 0.8.0

### Minor Changes

- f39f1dd: Adds `PhoneField`: a country code dropdown and the number, handed back as E.164 with no spaces (`+919876543210`), the form every Shop API phone input checks. `AddressFields` and the baseline checkout use it; a theme's own contact or sign-in phone field may switch from `TextField` to `PhoneField` (it needs `codeLabel`, `country` and `locale`). The phone error now reads "Check the country code and the number."

### Patch Changes

- 20a4abf: No theme has to change (#1145). `useCheckout` leaves the delivery step out of `steps` until the cart has a delivery address, so a store with one delivery option no longer shows the step before the address and then drops it.
- d3ce20b: No theme has to change (#1134). While a listing loads after a filter or sort changes, `useListing` (and so `useCollection` and `useSearch`) keeps the last facets of the same collection or search, so a theme's filter panel stays on screen and only the products reload.

## 0.7.0

### Minor Changes

- 5cd08d3: Checkout asks the Shop API twice less (#1105): Review shows the cart its `checkout` answer holds instead of reading it again, and the ways to pay are asked alongside the cart when checkout opens, not after it, and only when the browser holds a cart or a signed-in shopper. A refused Review or Place order still reads the cart again. Themes change nothing.
- 5cd08d3: Live pictures from the asset host (#1105): `<Image>` keeps the address a built page named a picture by while the Shop API's fresh answer names the same file, so a live page's pictures stay on their asset-host copies after it loads instead of being asked for again through the Shop API. Themes change nothing.
- f7ba62e: Only adds; no theme has to change. `<StoreLogo className>` shows the store's logo from Site settings › Brand, or its name while it has none, loaded at once and never resized. The store's favicon is now in every page's head (`<link rel="icon">`), on the live site and in the preview; `Head` gains an optional `icon`, which `useHead` never passes on, so the favicon stays the store's.

## 0.6.1

### Patch Changes

- The publish gate's visual diff compares an upgrade with the live site as shoppers see it: the live page gets the same shop data as the new build (#1087), and its own scripts run from the asset host (#1092). An upgrade is refused only for a real change of look. Themes change nothing.

## 0.6.0

### Minor Changes

- aa41704: The theme guard lets a theme do two more honest things. A `t()` key typed as a list of written names (`['hero.one', 'hero.two'] as const`) is accepted, and each name is checked against every language like a written key, so slides, tabs and other repeated parts can loop. CSS transitions and keyframes may animate colours, backgrounds, `box-shadow`, `fill` and `stroke` as well as `transform`, `opacity` and `filter`; properties that move layout stay refused. Themes change nothing.

## 0.5.0

### Minor Changes

- d7db644: Search suggestions (#1070): `SearchField` takes an optional `suggest`, how many products (up to 4) to show under the box while the shopper types. Once typing pauses (250 ms, two letters or more) core asks the Shop API for the matching products and lists each with its picture, name and sealed price, linked to the product, then "See all results for “…”", or says "No products match “…”." (core's `search.suggest.*` messages). The box is a combobox: arrows move, Enter opens the highlighted product or the results, Escape closes, and a failed lookup hides the list without stopping the search. The theme styles the list through its form's class. Nothing changes for a theme that leaves `suggest` out.

## 0.4.0

### Minor Changes

- 894c7b1: Live catalogue pages (#1011): the catalogue snapshot's version 2 carries the Shop API's recorded answers (`catalogue`, `snapshotCatalogueSchema`, `maxSnapshotProducts`, `maxSnapshotCollections` in `./guard`), `recordedShopClient` and `recordedAnswer` answer core's questions from them offline (`catalogueQueries` names those questions, `productPath` and `collectionPath` their addresses), `answeredRender` renders a page from them, answering each question once per build, and `PrefilledProvider` lets `useShopData` start from a built page's answers and refresh them from the Shop API. The snapshot caps version pages at `maxSnapshotVersionPages`, the long-names edge case stretches the catalogue too, and the gate takes each item page's own price and legal notices (`items`). A route's client-rendered page no longer needs the sealed price, and the crawl check leaves product version addresses out of the sitemap (`isVersionPath`). The theme API is unchanged; the publish gate asks a product page for the sealed price and legal notices when its product has them.

### Patch Changes

- 018d45d: Tests only: the product page test waits for the page title, which the head sets in an effect after the product's name shows. No change to what the package ships.

## 0.3.0

### Minor Changes

- 4783793: Add `MerchantImage` to the theme API: a picture the merchant chose in Storefront › Assets, named by its asset id (written in the theme's content) and fetched by core, so a theme still never writes an address. Nothing changes for existing themes.

## 0.2.0

### Minor Changes

- bab5352: "Pin on map" (#814): `AddressFields` ends with an optional map pin, saved on the address as `latitude` and `longitude` (`AddressDraft.pin`, `CartAddress.pin`, a saved address's `pin`). It shows only when the Shop API's `store.mapFrame` is set, and loads the map only when the shopper taps it, in a sandboxed frame on the hooks host (`ui/headless/pinFrame.ts`) so Google never runs under the store's CSP; it works by keyboard with its point as text, moves to the shopper's own location on "Use my location" (the browser asks permission only then), stays open after Confirm, fills the address fields still empty from what Google finds at the pin (`fillFromPlace`, never replacing what was typed), hides when the map fails or says nothing in 15 s, and asks Google for nothing on a preview or in the studio frame. `storeCsp` takes the page's path, and `pageHeaders` hands it over; `storeCspSchema` takes an optional `mapsFrameOrigin`, which only the `checkout/` and `account/` pages add, to `frame-src` alone (storefront ARCHITECTURE §3.5). Core's messages add `address.map.*`.
- 168dead: The order page shows an own-delivery order's delivery (#859, api/DELIVERY.md §7): `useOrder().order.tracking` (`OrderTracking`, with `TrackingStep` and `TrackingState`, exported from `/theme`) gives the steps reached with their times in the store's time zone and the steps still to come, and, only while a rider is assigned or has the order, the rider's first name, vehicle and a `tel:` link to call, and the handover code ("Give this code to your rider…"); once the delivery ends, the steps alone. Each step carries its progress in words (`TrackingStep.progressLabel`: Done, Current step, Still to come, or Ended here), so no step is told apart by colour alone. Core words all of it (`order.delivery.*` in its messages), so every theme says the same, and asks the Shop API for `delivery { state steps rider handoverCode }` only: never the rider's position, the arrival estimate or a map, and not the rider's photo, which the website cannot load yet. `tracking` is optional on `Order` and null for any other order, so a theme that does not show it, and a courier order, read as before. The baseline theme lays it out in `DeliveryTracking`.
  
  `Link` now also takes `tel:` and a dialable number (an optional `+` and 6 to 15 digits) so the rider can be called; any other `tel:` address, `sms:`, `mailto:` and every other scheme are still rendered as text, as before.
- c00a0e1: Checkout applies the sole delivery option for the shopper and omits the delivery step when a store offers exactly one shipping method (the step returns only if applying it fails); with several the shopper still chooses, and with none the step explains it can't be delivered. The decision lives in the checkout controller, so every theme and the baseline fallback behave the same.
- 206c6ab: `dripfunnel-check` (#974), a store repo's `pnpm check`: the validator over the theme files git holds, as they are on disk, on a developer's machine, before a push to `main` goes live. It prints each problem as `file:line  rule  message`, names theme files never added to git and files changed since `git add`, exits 1 on any problem, and names what only the build checks: that `content/` holds exactly the store's languages, copying the brand's fields, a CSS `url()`'s media id and a custom path already in use. The validator now finds its own files with `fileURLToPath`, so it runs on Windows as well as in the build image. `./guard`'s exports are unchanged.

### Patch Changes

- a55ec8e: Test fixtures use the new zone names (#907); no change to the package's behaviour or exports.

## 0.1.0

### Minor Changes

- 1917414: The account's list of orders (#813): `useOrders` (from `./theme`) reads the signed-in shopper's orders from the Shop API's new `orderHistory`, newest first, 20 at a time, with `loadMore`, and each `OrderRow`'s day, item count, payment and total; it is `signedOut` and asks nothing on a preview or in the studio frame. Core's messages add `orders.title`.
- 5bac784: `BaselineCheckout`: core's own checkout, in core's words and look, which `CheckoutBoundary` hands a shopper to once the theme's checkout throws. `smokeShop`, `smokeShopper`, `smokeProductSlug` and `smokeProblems` (from `./guard`): the checkout smoke test's offline Shop API, with a test product and cash on delivery in test mode, the test shopper's details, and the words for a test purchase that didn't complete. A problem a boundary catches before the page has set its reporter (a checkout that throws on its first render) is held and sent once it is, instead of being lost.
- a1aa621: The browse hooks (#307 part 2). `./theme` gains `useProduct` (versions, options with their availability, the chosen version's price, stock and photos, a version's own address `/products/{slug}/{version}/`, and the market's legal details for `LegalNotices`), `useCollection` (with `/collections/all/` as every product), `useCollections`, `useSearch`, `useProducts` and `useListing` (filters with OR within a filter and AND across, sort and the page's cursor in the address, `fetchMore`), and `useMenu`, the merchant's menu.
- 850a862: The browser side of browsing (#307 part 1). `./theme` gains the browser hooks (`useLocation`, `navigate`, `useMediaQuery`, `useReducedMotion`, `useInView`, `useScrollProgress`, `usePointer`), `<Image>` and `<Video>` for the store's own media, `useHead`, and the headless `Checkbox`, `Select` and `SearchField`. `StorefrontProvider` takes the page's `address` for a static build and keeps the store's head (noindex outside the live site); `createShopClient` takes `onError`; `PreviewClosed`, `previewClosedCode` and `setRouterBase` serve core's runtime; breadcrumbs show a separator between crumbs.
- c287047: `./theme` gains `AddToCart` and `BuyNow` (#313 part 2): the theme words and styles them, `useCart` adds or buys now, and each carries a `data-df-action` marker the checkout smoke test finds.
- 5f55290: The cart (#313 part 1). `./theme` gains `useCart` (the Shop API's active order as the only cart state: lines, codes, offers and totals as the engine answers them; `add`, `setQuantity`, `remove`, `applyCode`, `removeCode` and `buyNow`, each shown at once and replaced by the engine's answer), the sealed `OrderSummary` (part `summary`) and the headless `CodeField`. Core keeps the cart and session tokens the Shop API hands out (`storedShopState`, the runtime's client `state`).
- 2854a1f: The checkout controller (#313 part 3). `./theme` gains `useCheckout` (contact → delivery address → delivery → payment → review, the engine deciding what each step needs; placing the order and taking its payment), `PlaceOrder`, the sealed `PaymentElement` (part `payment`), the headless `Form`, `SubmitButton`, `TextField`, `Choices` and `AddressFields`, and `addressDraft` and `orderPath`. The payment adapters load Stripe.js (`@stripe/stripe-js`), Razorpay, Cashfree and PayPal only when the shopper pays with them; express wallets only on a live shop. `installTrustedTypes` takes `paymentHosts`; `guestShopState` is the preview's client state; checkout requires the payment element and the summary where core gave it a price.
- 77f4ea8: Content pages and the blog (#324): the optional routes `contentPage`, `blog` and `blogPost` (`contentRoutes`, `contentAddresses`), which the validator and the gate check once a theme maps them; `useContentPage`, `useBlog`, `useBlogPost` and `useProductCards` (from `./theme`); `seoFor` takes an `article` for a post's Article structured data, and the build snapshot (`catalogueSnapshotSchema`) takes the store's published `posts`, so a build writes each post's page with it. `requiredParts` takes any theme route.
- 47d2988: The publish gate's report now passes when only its advisory checks fail: budgets, no-js and crawl, and the visual diff unless the publish must keep the look (new exports `advisoryChecks` and `blocksPublish`). The failing checks and their words stay in the report, so a build that misses a budget can go live with them as suggestions.
- 2f6390a: `consentStorageKey` (where the shopper's consent choice is kept) and `settleMs` (how long a sealed component's own check waits before its second look) are exported, so the publish gate's check step uses core's values instead of restating them.
- df39afb: The publish gate's blocking-time refusal now shows its three timings and, when the page's weight carries it, the CPU slowdown they were taken at (the new optional `PageWeight.cpuSlowdown`), so a refusal on a slow runner can be told from a heavy theme.
- 0694d4f: `useOrder` (from `./theme`) reads the order `/order/{id}/` names, asking the provider about a card payment still pending, with a bank transfer's details while it is awaited, and `payAgain` for a card payment that hasn't gone through (`useRepay`, the checkout's payment flow for a placed order). `OrderSummary` also takes a placed `order`, listing its lines and what was charged.
- 2fe41c4: The platform blocks (#304 part 2): `createShopClient` sends the store key, language, currency, market, cart and session headers and decodes answers with zod (`query`); `loadStore` and `StorefrontProvider`; `createI18n` with core's English messages; `formatMoney` and `toDecimal` for minor units; the required components `Price`, `ConsentBanner` with `ConsentSettingsButton` and `openConsentSettings`, `PreviewBanner`, `LegalNotices` and `PoweredBy`; `seoFor`; `createAnalytics` with GA4, Google Tag Manager (which needs both analytics and marketing consent) and Meta Pixel, each only after consent, loading scripts only over https from the analytics hosts (Google Consent Mode and Meta's consent call, so a withdrawal reaches the provider's own script) and taking the Shop API's money; the route list and `defineTheme` routes; the font allowlist (`fonts`, `fontStack`) and the WCAG contrast check (`contrastRatio`, `readableOn`); and `@dripfunnel/storefront-core/testing`.
- f0bb8c0: Gift cards, downloads and services (#324): `useCart` adds a gift card with its recipient (`AddToCart` and `BuyNow` take `gift`), applies or removes a gift card's number, and gives the cart's `giftCard` and each line's `gift`; `useProduct` gives the product's `kind` (a gift card's expiry, a download's limit and days, a service's duration and place); `useOrder` gives an order's `giftCard`, `downloads` and `licenceKeys`, and each line's gift recipient. `OrderSummary` shows a gift card's part and what is left after it. `TextField` takes `type="date"`.
- 384ebc0: The publish gate's suites in `./guard` (storefront ARCHITECTURE §4.2 step 3): `runGate` and one function per check (`validator`, `contracts`, `sealed`, `checkout`, `axe`, `budgets`, `no-js`, `crawl`, `content`, `visual-diff`, `edge-cases`) over what the build image's check step saw of a build, each reporting pass or fail in plain words; the catalogue snapshot a publish builds from (`catalogueSnapshotSchema`) and the edge-case catalogue (`edgeCases`). The route contract gains `routeAddresses`, where each core route lives on a live site, and `requiredParts` takes `priced: false` for a page core gave no price to show. `./testing` exports `sealedProblemWords`, which keeps to core's own part and problem names whatever a page reports.
- 4cca81b: The runtime walls (#481 part 2). `storeCsp` and `studioCsp` build a store's and the studio frame's Content Security Policy from a page's `inlineHashes` (never a nonce), and `pageHeaders` gives each HTML file of a build its header for the manifest; `installTrustedTypes` creates the `df-core` and narrow `default` policies, and analytics load their scripts through `df-core`. `<Link>` (now in `./theme`) opens another host in a new tab with `noreferrer noopener` in the studio frame, whose render mode is the new `studio`, and never carries a `javascript:` or `data:` address. `SectionBoundary` falls back to the baseline section and `CheckoutBoundary` switches a shopper to the baseline checkout for the visit, each reporting the failure.
- 5101dbc: Sealed components, branded commerce types and the visibility check (#481 part 1). `Price`, `PreviewBanner`, `PoweredBy`, `LegalNotices`, `ConsentBanner`, `ConsentSettingsButton` and the new `Breadcrumbs` render in a closed shadow root a theme styles only through its `className`, the `--df-*` custom properties and their `::part` names; the consent and preview banners sit in the top layer. `Money`, `Stock`, `Rating` and `Badge` are branded types only core's decoders make (`moneySchema`, `stockSchema`, `ratingSchema`, `badgeSchema`), replacing `ShopMoney`, `shopMoneySchema` and `isShopMoney`; `formatMoney`, `toDecimal`, `Price`, analytics and SEO take `Money`. Each sealed component checks it is seen after layout and reports one that isn't through `setProblemReporter` (the Shop API's `reportStorefrontProblem` under `StorefrontProvider`). `./testing` adds `visibilityProblems`, and `pageProblems` looks for the `data-df-sealed` mark. The validator refuses a cast to a commerce type (`code/core-type-cast`).
- 069c54a: `useSignIn` and `useAccount` (from `./theme`): sign-in by email and password or by an emailed or texted code (which also creates an account or sets a new password), keeping the session for the visit or longer; the signed-in shopper's details and addresses (`makeDefault` sends a saved address as it was saved), with sign-out. `useOrder` also reads an order in the account, `/account/orders/{id}/`. On a preview neither asks the Shop API anything.
- 8a04972: The store's brand and the home page's search and sharing through `useStorefront()` (#471): `loadStore` asks the Shop API for `favicon`, `tagline`, `social` (each network's https profile address; one that doesn't parse as https is dropped) and `seo` (`title`, `description`, `image`), and `ShopStoreSettings` carries them, with the new `StoreSeo` type. The catalogue snapshot (`snapshotStoreSchema`) takes the same fields, each optional, so a publish builds with them.
- 618fafb: `storeCsp` takes an optional `portalOrigin` (an https origin with no path) and lists it in `frame-ancestors`, so the store's portal can show its live site and preview pages in a frame (storefront ARCHITECTURE §3.5); without one the header keeps `frame-ancestors 'none'`. The catalogue snapshot's `csp` carries it.
- 1fdd69b: The studio frame's hot-swap entry point (storefront AI-STUDIO §4 step 5): `studioBasePath` reads `/__studio/{session}/` from core's own module address, `studioShopEndpoint` points the Shop API client under it, `studioPagePath` gives a page's path inside the frame, and `connectHotReload` loads each new bundle the store's Durable Object announces and applies only the newest, keeping the scroll; a failed load is tried again on the next notice, and a dropped socket is opened again after 1 second, doubling to 30.
- 3a29763: The studio frame answers the studio's messages (storefront AI-STUDIO §8): `connectStudioFrame` posts `df-studio:page` with the page's path on every navigation, the first included, and, while the portal's `df-studio:edit` is on, outlines hovered words (a dark dashed ring on a white halo, `studioHoverColors`) and turns a click on them into `df-studio:text` with their content key instead of following it. Messages go only to the portal's origin and are heard only from the portal's window at that origin, which `studioFramePage` writes into the frame's page beside its CSP and `studioPortalOrigin` reads back. `createI18n` takes a `createTextKeys()` map that remembers each theme string it renders with its key (`home:hero.title`; the first key on identical words). Nothing changes in live or preview mode.
- 7381257: A theme's own `t()` keys are accepted by `Translate`, and the media decoders live in a module without `'use client'` so server components can import them.
- c5a17d1: `./guard` gains the upgrade notes and codemod format the upgrade bot applies (storefront ARCHITECTURE §7.1, #485): `upgradeNoteSchema`, `codemodSchema`, `coreUpgradeNotes`, `notesBetween`, `compareVersions`, `applyCodemods`, `changesBetween`, `pinCore`, `baselineWithOwn` and `isThemePath`.
- 5ffa7bb: The validator's code rules (#480 part 2): imports from the allowlist only, no browser globals however they're reached, no walking the DOM, the JSX element and attribute allowlists, no text, address or brand field in code, and `t()` keys written out and present in every language. The new `@dripfunnel/storefront-core/theme` entry is what a theme imports: `useStorefront` and the required components.
- The validator's CSS Module rules (#480 part 3): every selector starts with a module class, and `+` or `~` leads only to another of its classes; no `*`, `html` or `body`; no `:global`, `@import`, `@font-face` or nested rules; `url()` only for the store's media ids (the new `mediaIds` in the context); no `df-` class, element or core attribute; z-index at most 99; transitions and keyframes only of transform, opacity and filter; no words in `content`.
- 9a2f575: The validator, `@dripfunnel/storefront-core/guard` (#480): `validateChange(files, context)` refuses a theme change whole when any file breaks a rule of storefront ARCHITECTURE §3.4, each problem naming the file, the line, a rule id and a plain-words message. This part covers the file allowlist with its caps (200 files, 100 KB a file, 2 MB in all) and symlinks; the content rules (strict JSON, every file and key in every language the store offers, no price, scarcity, urgency, rating or countdown claim, no copied brand field); and `routes.json` against the new `themeRoutesSchema`.
- 17ea2ce: `reportVitals`: real-user Core Web Vitals (LCP, INP, CLS), sent to the store's own `/shop-api/vitals` when a page is left, only if the shopper agreed to analytics (storefront ARCHITECTURE §9, #484).

### Patch Changes

- 5ea5cdb: `compareVersions` and the release-note schema accept a dev prerelease (`0.0.0-dev.7`) and order dev builds by run number.
- 6bad210: The phone check on checkout and on the account address form now matches the API's (a number with its country code, such as +919876543210), so a number the API would refuse is flagged on the form instead of failing the order. Spaces, dashes, dots and brackets are accepted and removed before the number is sent. The message tells the shopper to start with the country code.
- 6701d3f: The sealed order summary stacks each line's name and version as blocks, so a long name no longer runs into its version.
