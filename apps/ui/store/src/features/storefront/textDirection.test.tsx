// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ContentEntry } from '../../api/content'
import { EditTextDialog } from './EditTextDialog'
import type { StorefrontApi } from './storefrontApi'
import { TranslationPanel } from './TranslationPanel'

// A right-to-left language's text is written right to left, wherever the portal edits it (CATALOG-DESIGN N17).
afterEach(cleanup)

const post: ContentEntry = { id: '11111111-1111-4111-8111-111111111111', title: 'Questions', path: '/blog/faq', status: 'published', publishAt: null, author: 'Priya Shah', waitingForPublish: false, updatedAt: '2026-10-09T10:40:00Z', slug: 'faq', body: [{ kind: 'heading', text: 'Questions', assetId: null, alt: null, items: null, productIds: null }], seoTitle: null, seoDescription: null, tags: [], coverAssetId: null, revision: 1 }
const api = { loadContentTranslation: vi.fn().mockResolvedValue(null), loadDesignText: vi.fn().mockResolvedValue([{ key: 'pages:home.lead', text: 'Warm layers' }]) } as unknown as StorefrontApi
const fields = () => [...document.querySelectorAll('input:not([type]), textarea')].map((f) => [f.getAttribute('lang'), f.getAttribute('dir')])

describe('the direction of the text being edited', () => {
  it('writes a post’s Arabic translation right to left', async () => {
    render(<TranslationPanel entry={post} language="ar-SA" mainLanguage="en-US" canEdit api={api} onDirty={() => {}} onToast={() => {}} />)
    await waitFor(() => expect(fields().length).toBeGreaterThan(0))
    expect(new Set(fields().map(String))).toEqual(new Set(['ar-SA,rtl']))
  })

  it('writes each language in Edit text its own way: English left to right, Hebrew right to left', async () => {
    render(<EditTextDialog textKey="pages:home.lead" page="home" pageLabel="Home" languages={['en-US', 'he-IL']} api={api} onCancel={() => {}} onNotHere={() => {}} onSaved={() => {}} onPartlySaved={() => {}} />)
    await waitFor(() => expect(fields()).toEqual([['en-US', 'ltr'], ['he-IL', 'rtl']]))
  })
})
