import { readFileSync } from 'node:fs'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BrandFile } from '../../api/branding'
import type { Me } from '../../api/me'
import { messages } from '../../messages'
import type { PartnerRole } from '../shell/partnerRoles'
import { Branding, type BrandingProps } from './Branding'
import { draftOf, invalidFields, isDirty, publishConsequence, refusalText } from './brandDraft'
import { brandPresets, presetOf } from './brandPresets'
import { kaufladenBranding, northstarBranding } from './brandingTestData'

const textOf = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '’').replace(/&amp;/g, '&')
const render = async (element: ReactNode) => {
  const router = createRouter({ routeTree: createRootRoute({ component: () => element }), history: createMemoryHistory({ initialEntries: ['/branding'] }) })
  await router.load()
  return renderToString(<RouterProvider router={router} />)
}
const owner: Me = { id: 'pu-1', name: 'Maya Ortiz', email: 'maya@northstar.com', role: 'partner-owner', partner: { id: 'p-northstar', name: 'Northstar Commerce', product: 'Northstar Shops', host: 'store.northstar.com', state: 'live' } }
const noop = () => undefined
const words = messages.branding

const view = (props: Partial<BrandingProps> = {}, role: PartnerRole = 'partner-owner', partnerId = 'p-northstar') => {
  const branding = partnerId === 'p-kaufladen' ? kaufladenBranding : northstarBranding[role]
  const original = draftOf(branding)
  return render(
    <Branding
      me={{ ...owner, role, partner: { ...owner.partner, id: partnerId } }}
      branding={branding}
      draft={original}
      original={original}
      tab="look"
      forced={null}
      busy={false}
      uploading={null}
      preview={{ screen: 'signin', device: 'desktop', mode: 'light', onScreen: noop, onDevice: noop, onMode: noop }}
      onDraft={noop}
      onDiscard={noop}
      onPublish={noop}
      onUpload={noop}
      onReload={noop}
      {...props}
    />,
  )
}

describe('Branding', () => {
  it('shows the look with every colour theme, and the preview in the partner’s own variables only', async () => {
    const html = await view()
    const text = textOf(html)
    expect(text).toContain(words.look.productName)
    for (const preset of brandPresets) expect(text).toContain(words.look.presets[preset.key])
    expect(html.match(/<input type="radio"[^>]*name="brand-preset"/g)).toHaveLength(brandPresets.length)
    expect(html).not.toMatch(/type="color"/)
    expect(text).toContain(words.preview.frame)
    expect(html).toContain(`aria-label="${words.preview.deviceLabel}"`)
    expect(text).toContain(words.preview.signInTitle)
    expect(text).not.toContain(words.unpublished)
    const root = /<div class="pv-root"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? ''
    expect(root).toContain('--pv-primary:#0F5E63')
    expect(root).toContain('--pv-font:&quot;Nunito&quot;, system-ui, sans-serif')
    expect(root).not.toContain('--df-')
    expect(html).not.toMatch(/style="[^"]*--df-color/)
  })

  it('offers the words with the contract’s rule on "Powered by" and the Impressum where required', async () => {
    const northstar = textOf(await view({ tab: 'words' }))
    expect(northstar).toContain(words.words.poweredChoice)
    expect(northstar).not.toContain(words.words.impressumRequired)
    const kaufladen = await view({ tab: 'words' }, 'partner-owner', 'p-kaufladen')
    expect(textOf(kaufladen)).toContain(words.words.poweredFixed)
    expect(textOf(kaufladen)).toContain(words.words.impressumRequired)
    expect(textOf(kaufladen)).toContain(words.words.dpaNeeded)
    expect(kaufladen).toMatch(/<input type="checkbox"[^>]*disabled=""/)
    expect(kaufladen).toMatch(/<input type="checkbox"[^>]*checked=""/)
  })

  it('keeps colours saved before the themes, named as the current ones, until a theme is picked', async () => {
    const original = draftOf(northstarBranding['partner-owner'])
    expect(presetOf(original.look.primary, original.look.accent)).toBeUndefined()
    const html = await view()
    expect(textOf(html)).toContain(`${words.look.current} #0F5E63 · #E8C9A0`)
    expect(html).not.toMatch(/name="brand-preset"[^>]*checked=""/)
  })

  it('marks the picked theme, previews it, and offers Publish with how many stores it affects', async () => {
    const original = draftOf(northstarBranding['partner-owner'])
    const desertSun = brandPresets.find((preset) => preset.key === 'desertSun')
    if (!desertSun) throw new Error('desertSun preset missing')
    const draft = { ...original, look: { ...original.look, primary: desertSun.primary, accent: desertSun.accent.toLowerCase() } }
    expect(presetOf(draft.look.primary, draft.look.accent)?.key).toBe('desertSun')
    expect(isDirty(draft, original)).toBe(true)
    const html = await view({ draft })
    const text = textOf(html)
    expect(html.match(/name="brand-preset"[^>]*checked=""/g)).toHaveLength(1)
    expect(text).not.toContain(words.look.current)
    expect(text).toContain('Unpublished changes. Merchants still see the published version. This affects 84 stores.')
    const root = /<div class="pv-root"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? ''
    expect(root).toContain('--pv-primary:#1E2640')
    expect(html).toMatch(/<button[^>]*class="df-button df-button--primary"(?! disabled)[^>]*>Publish…<\/button>/)
  })

  it('keeps Discard and a refused Publish… on one line, with the reason announced on a row of its own beneath them', async () => {
    const original = draftOf(northstarBranding['partner-owner'])
    const html = await view({ draft: { ...original, look: { ...original.look, productName: '' } } })
    const bar = /<div role="status" class="df-brand-unpublished">([\s\S]*?)<\/div><div class="df-brand-layout">/.exec(html)?.[1] ?? ''
    const reasonId = /<button[^>]*disabled=""[^>]*aria-describedby="([^"]+)"[^>]*>Publish…<\/button>/.exec(bar)?.[1]
    expect(bar).toContain(`<p id="${reasonId}">${words.fixFields}</p>`)
    // jsdom has no layout: the bar's grid gives the denied control's reason its own row (#366).
    const css = readFileSync(new URL('./branding.css', import.meta.url), 'utf8').replace(/\s+/g, ' ')
    expect(css).toContain('.df-brand-unpublished .df-denied { display: contents; }')
    expect(css).toMatch(/\.df-brand-unpublished \.df-denied p \{ grid-column: 1 \/ -1;/)
  })

  it('states what a publish changes, and words each refusal with the API’s fix where it has one', () => {
    expect(publishConsequence(84)).toBe('This changes the merchant portal and emails for 84 stores. Their shops don’t change.')
    expect(publishConsequence(0)).toBe(words.dialog.consequenceNone)
    expect(refusalText({ ok: false, reason: 'CONTRAST_FAILS', fix: 'Try a darker primary.' })).toBe('Try a darker primary.')
    expect(refusalText({ ok: false, reason: 'POWERED_BY_FIXED_BY_CONTRACT' })).toBe(words.refused.POWERED_BY_FIXED_BY_CONTRACT)
  })

  it('marks an address the API would refuse, and never fixes it', () => {
    const original = draftOf(northstarBranding['partner-owner'])
    expect(invalidFields({ ...original, words: { ...original.words, supportEmail: 'help', termsUrl: 'northstar' } }).sort()).toEqual(['supportEmail', 'termsUrl'])
    expect(invalidFields(original)).toEqual([])
  })

  it('marks a link that isn’t https or whose host can’t exist, in any of the five, with the message', async () => {
    const original = draftOf(northstarBranding['partner-owner'])
    for (const field of ['supportUrl', 'helpUrl', 'termsUrl', 'privacyUrl', 'dpaUrl'] as const) {
      for (const link of ['https://.softobotics.com', 'https://a..b', 'https://localhost', 'http://northstar.com']) {
        const draft = { ...original, words: { ...original.words, [field]: link } }
        expect(invalidFields(draft), `${field} ${link}`).toEqual([field])
        expect(await view({ draft, original, tab: 'words' })).toContain(`<p id="brand-${field}-error" class="df-field-hint df-brand-error">${words.words.urlInvalid}</p>`)
      }
      for (const link of ['', 'https://northstar.com', 'https://northstar.com/shops/help']) {
        expect(invalidFields({ ...original, words: { ...original.words, [field]: link } }), `${field} ${link}`).toEqual([])
      }
    }
  })

  it('disables the controls with the reason for Finance, Support and Read-only', async () => {
    for (const role of ['partner-finance', 'partner-support', 'partner-read-only'] as const) {
      const html = await view({}, role)
      expect(textOf(html)).toContain(words.viewNote)
      expect(html).toMatch(/<input id="brand-product"[^>]*disabled=""/)
    }
  })

  describe('brand files', () => {
    const withFiles = (files: Partial<Record<BrandFile, string>>, screen: 'signin' | 'header' = 'signin', mode: 'light' | 'dark' = 'light') => {
      const branding = northstarBranding['partner-owner']
      const original = draftOf(branding)
      const draft = { ...original, look: { ...original.look, files: { logoLight: '', logoDark: '', mark: '', favicon: '', appIcon: '', appIconForeground: '', splash: '', ...files } } }
      return view({ draft, original, preview: { screen, device: 'desktop', mode, onScreen: noop, onDevice: noop, onMode: noop } })
    }
    const url = (key: string) => `/api/uploads/brand-file?key=${encodeURIComponent(key)}`

    it('shows a thumbnail and Remove for a file that is set, and None yet without Remove for one that is not', async () => {
      const html = await withFiles({ mark: 'partners/p/brand/m.png' })
      expect(html).toContain(`class="df-brand-thumb" src="${url('partners/p/brand/m.png')}"`)
      expect(html).toContain(`aria-label="${words.look.removeLabel.replace('{file}', words.look.files.mark)}"`)
      expect(html).not.toContain(`aria-label="${words.look.removeLabel.replace('{file}', words.look.files.logoLight)}"`)
      expect(textOf(html)).toContain(words.look.noFile)
    })

    it('says Upload on a tile with no file and Replace on one with a file, and Upload again once the file is removed', async () => {
      const tile = (html: string, file: BrandFile) => {
        const start = html.indexOf(`<strong>${words.look.files[file]}</strong>`)
        return textOf(html.slice(start, html.indexOf('</li>', start)))
      }
      const label = (html: string, text: string, file: BrandFile) => html.includes(`aria-label="${text.replace('{file}', words.look.files[file])}"`)
      const set = await withFiles({ mark: 'partners/p/brand/m.png', appIcon: 'partners/p/brand/icon.png' })
      for (const file of ['mark', 'appIcon'] as const) {
        expect(tile(set, file)).toContain(`${words.look.replace}${words.look.remove}`)
        expect(label(set, words.look.replaceLabel, file)).toBe(true)
        expect(label(set, words.look.uploadLabel, file)).toBe(false)
      }
      for (const file of ['logoLight', 'logoDark', 'favicon', 'appIconForeground', 'splash'] as const) {
        expect(tile(set, file)).toContain(words.look.noFile + words.look.upload)
        expect(tile(set, file)).not.toContain(words.look.replace)
        expect(label(set, words.look.uploadLabel, file)).toBe(true)
        expect(label(set, words.look.replaceLabel, file)).toBe(false)
      }
      const removed = await withFiles({ mark: '', appIcon: '' })
      expect(tile(removed, 'mark')).toContain(words.look.noFile + words.look.upload)
      expect(label(removed, words.look.uploadLabel, 'appIcon')).toBe(true)
      expect(removed).not.toContain(`aria-label="${words.look.removeLabel.replace('{file}', words.look.files.mark)}"`)
    })

    it('groups the mobile app images under Mobile app, PNG only, each with what it must be', async () => {
      const html = await withFiles({ appIcon: 'partners/p/brand/icon.png' })
      const app = html.slice(html.indexOf('id="brand-app-group"'))
      expect(textOf(app)).toContain(words.look.appGroup)
      for (const file of ['appIcon', 'appIconForeground', 'splash'] as const) {
        const label = file === 'appIcon' ? words.look.replaceLabel : words.look.uploadLabel
        expect(app).toMatch(new RegExp(`<input type="file" accept="image/png"[^>]*aria-label="${label.replace('{file}', words.look.files[file])}"`))
        expect(textOf(app)).toContain(words.look.appHints[file])
      }
      expect(app).toContain(`class="df-brand-thumb" src="${url('partners/p/brand/icon.png')}"`)
      expect(app).toContain(`aria-label="${words.look.removeLabel.replace('{file}', words.look.files.appIcon)}"`)
      expect(app).not.toContain(`aria-label="${words.look.removeLabel.replace('{file}', words.look.files.splash)}"`)
    })

    it('shows Uploading in the row being uploaded, and only there', async () => {
      const html = await view({ uploading: 'splash', busy: true })
      expect(html.match(new RegExp(words.look.uploading, 'g'))).toHaveLength(1)
      expect(html.slice(html.indexOf(words.look.files.splash))).toContain(words.look.uploading)
    })

    it('disables every upload, Mobile app included, for a role that can’t change branding', async () => {
      const html = await withFiles({})
      const readOnly = await view({}, 'partner-read-only')
      expect(html.match(/<input type="file"[^>]*disabled=""/g) ?? []).toHaveLength(0)
      expect(readOnly.match(/<input type="file"[^>]*disabled=""/g)).toHaveLength(7)
    })

    it('draws the light logo on the sign-in card, the dark one in dark mode and in the header', async () => {
      const files = { logoLight: 'partners/p/brand/l.png', logoDark: 'partners/p/brand/d.png' }
      expect(await withFiles(files)).toContain(`class="pv-logo" src="${url(files.logoLight)}"`)
      expect(await withFiles(files, 'signin', 'dark')).toContain(`class="pv-logo" src="${url(files.logoDark)}"`)
      expect(await withFiles(files, 'header')).toContain(`class="pv-logo" src="${url(files.logoDark)}"`)
    })

    it('falls back to the mark, then to a plain tile', async () => {
      const marked = await withFiles({ mark: 'partners/p/brand/m.png' })
      expect(marked).toContain(`<span class="pv-mark" aria-hidden="true"><img src="${url('partners/p/brand/m.png')}"`)
      expect(marked).not.toContain('class="pv-logo"')
      expect(await withFiles({})).toContain('<span class="pv-mark" aria-hidden="true"></span>')
    })
  })
})
