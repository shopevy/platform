// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranslationRow } from '../../api/translations'
import { TranslationView } from './TranslationView'

const rows: TranslationRow[] = [
  { entity: 'product', entityId: 'p1', field: 'name', main: 'Linen shirt', text: null, status: 'missing' },
  { entity: 'product', entityId: 'p1', field: 'description', main: '<p>Soft</p>', text: null, status: 'missing' },
]

vi.mock('../../api/translations', () => ({ loadProductTranslation: () => Promise.resolve(rows), saveProductTranslation: vi.fn() }))

afterEach(cleanup)

const view = (language: string) => render(<TranslationView productId="p1" language={language} mainLanguage="en-US" supplier={false} disabled={false} onSaved={() => {}} onRows={() => {}} onDirty={() => {}} />)

describe('a translation’s fields take its language’s direction (CATALOG-DESIGN N17)', () => {
  it('writes Arabic right to left, the name and the description alike', async () => {
    view('ar-SA')
    const [name, description] = await screen.findAllByRole('textbox')
    expect([name?.getAttribute('dir'), name?.getAttribute('lang')]).toEqual(['rtl', 'ar-SA'])
    expect([description?.getAttribute('dir'), description?.getAttribute('lang')]).toEqual(['rtl', 'ar-SA'])
  })

  it('keeps a left-to-right language left to right', async () => {
    view('fr-FR')
    const [name] = await screen.findAllByRole('textbox')
    expect(name?.getAttribute('dir')).toBe('ltr')
  })
})
