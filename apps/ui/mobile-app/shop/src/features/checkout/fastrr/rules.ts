// Shiprocket Checkout has no native SDK: its web window runs in a web view on the store's origin. These are its rules that need no screen.

/** Fastrr's script must have opened its window by then, or the web view is closed with an error. */
export const fastrrLoadLimitMs = 15_000

export const storeOrigin = (host: string): string => `https://${host}`

/** What the page tells the app: Fastrr's window opened, the shopper closed it, or its script could not run. */
export type FastrrMessage = 'opened' | 'exit' | 'failed'

const messages: readonly FastrrMessage[] = ['opened', 'exit', 'failed']

export const messageOf = (data: string): FastrrMessage | null => {
  try {
    const parsed: unknown = JSON.parse(data)
    const type = typeof parsed === 'object' && parsed !== null && 'type' in parsed ? parsed.type : null
    return messages.find((m) => m === type) ?? null
  } catch {
    return null
  }
}

// `<` is escaped so no value can close the script it is written into.
const literal = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c')

/** The page that loads Fastrr's styles and script and opens its window for the token, posting each outcome to the app. */
export const fastrrPage = ({ scriptUrl, stylesUrl, token, fallbackUrl }: { scriptUrl: string; stylesUrl: string; token: string; fallbackUrl: string }): string => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><script>
(function () {
  var facts = ${literal({ scriptUrl, stylesUrl, token, fallbackUrl })};
  var post = function (type) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: type })); };
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = facts.stylesUrl;
  document.head.appendChild(css);
  var js = document.createElement('script');
  js.src = facts.scriptUrl;
  js.async = true;
  js.onerror = function () { post('failed'); };
  js.onload = function () {
    try {
      if (!window.HeadlessCheckout) { post('failed'); return; }
      window.HeadlessCheckout.addToCart(undefined, facts.token, { fallbackUrl: facts.fallbackUrl }, function (event) { if (event && event.exitCheckout) post('exit'); });
      post('opened');
    } catch (e) { post('failed'); }
  };
  document.head.appendChild(js);
})();
</script></body></html>`

/** Where Fastrr sends the shopper if its window cannot open: a page of the store, which the app takes as a failure. */
export const fallbackUrlOf = (host: string): string => `${storeOrigin(host)}/cart/`

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// React Native's `URL` has no `pathname`, so the address is read by pattern.
const onStore = (host: string) => new RegExp(`^https?://${escaped(host)}(?::\\d+)?(/[^?#]*)?(?:[?#].*)?$`, 'i')
const orderPath = /^\/order\/([A-Za-z0-9_-]+)\/?$/

/** A navigation in the web view: the paid order's page (`/order/{cart id}/`), another store page (Fastrr gave up), or one it may load (the root, Fastrr's, a bank's). */
export type Navigation = { kind: 'order'; orderId: string } | { kind: 'store' } | { kind: 'load' }

export const navigationOf = (url: string, host: string): Navigation => {
  const match = onStore(host).exec(url)
  if (!match) return { kind: 'load' }
  const path = match[1] ?? '/'
  const orderId = orderPath.exec(path)?.[1]
  if (orderId) return { kind: 'order', orderId }
  return path === '/' ? { kind: 'load' } : { kind: 'store' }
}
