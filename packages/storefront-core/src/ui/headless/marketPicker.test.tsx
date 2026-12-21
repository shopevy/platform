// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Provided, shopAnswering } from '../../../test/shop'
import { setMarketPath } from '../../platform/browser/market'
import type { RenderMode } from '../../platform/store/context'
import { MarketPicker } from './marketPicker'

const home = { id: 'm1', name: 'Home', primary: true, webMode: 'main', pathPrefix: null }
const us = { id: 'm2', name: 'United States', primary: false, webMode: 'path', pathPrefix: 'us' }
const uk = { id: 'm3', name: 'United Kingdom', primary: false, webMode: 'path', pathPrefix: 'uk' }

const show = async (markets: unknown[], { mode = 'live' as RenderMode, path = '/' } = {}) => {
  history.replaceState(null, '', path)
  const asked = shopAnswering(() => ({ data: { store: { markets } } }))
  render(
    <Provided mode={mode}>
      <MarketPicker />
      <button type="button">After</button>
    </Provided>,
  )
  await act(async () => undefined)
  await act(async () => undefined)
  return asked
}
const toggle = () => screen.queryByRole('button', { name: /^Change market/ })
const links = () => screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])

beforeEach(() => history.replaceState(null, '', '/'))
afterEach(() => {
  cleanup()
  setMarketPath(null)
  vi.unstubAllGlobals()
})

describe('the market dropdown', () => {
  it('names the shopper’s market and links to each market’s home page', async () => {
    await show([home, us, uk])
    expect(toggle()?.getAttribute('aria-label')).toBe('Change market: Home')
    expect(links()).toEqual([])
    fireEvent.click(toggle() as HTMLElement)
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true')
    expect(links()).toEqual([
      ['Home', '/', 'true'],
      ['United States', '/us/', null],
      ['United Kingdom', '/uk/', null],
    ])
  })

  it('under a market’s path names that market, and never puts a link under the path', async () => {
    setMarketPath('uk')
    await show([home, us, uk], { path: '/uk/' })
    fireEvent.click(toggle() as HTMLElement)
    expect(links()).toEqual([
      ['Home', '/', null],
      ['United States', '/us/', null],
      ['United Kingdom', '/uk/', 'true'],
    ])
  })

  it('closes on Escape with the focus back on its button, and when the focus leaves it', async () => {
    await show([home, us])
    fireEvent.click(toggle() as HTMLElement)
    fireEvent.keyDown(screen.getByRole('link', { name: 'United States' }), { key: 'Escape' })
    expect(links()).toEqual([])
    expect(document.activeElement).toBe(toggle())
    fireEvent.click(toggle() as HTMLElement)
    fireEvent.blur(toggle() as HTMLElement, { relatedTarget: screen.getByRole('button', { name: 'After' }) })
    expect(links()).toEqual([])
  })

  it('remembers the market picked, the primary one included, so the edge opens it at the main address (#2024)', async () => {
    const saved = vi.spyOn(document, 'cookie', 'set')
    await show([home, uk])
    for (const [name, value] of [['United Kingdom', '/uk/'], ['Home', '/']] as const) {
      fireEvent.click(toggle() as HTMLElement)
      const link = screen.getByRole('link', { name })
      link.addEventListener('click', (e) => e.preventDefault())
      fireEvent.click(link)
      expect(saved).toHaveBeenLastCalledWith(`df-market=${value}; path=/; max-age=31536000; samesite=lax; secure`)
    }
    saved.mockClear()
    fireEvent.click(toggle() as HTMLElement)
    const link = screen.getByRole('link', { name: 'United Kingdom' })
    fireEvent(link, new MouseEvent('auxclick', { bubbles: true, button: 2 }))
    expect(saved).not.toHaveBeenCalled()
    fireEvent(link, new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(saved).toHaveBeenCalledTimes(1)
    saved.mockRestore()
  })

  it('draws nothing with one market, or when the others have no address of their own', async () => {
    await show([home])
    expect(toggle()).toBeNull()
    cleanup()
    await show([home, { ...us, webMode: 'main', pathPrefix: null }, { ...uk, pathPrefix: 'cart' }, { ...uk, id: 'm4', pathPrefix: 'en' }])
    expect(toggle()).toBeNull()
  })

  it('asks for and draws nothing on another page, or off the live shop', async () => {
    expect(await show([home, us], { path: '/cart/' })).toEqual([])
    expect(toggle()).toBeNull()
    for (const mode of ['preview', 'studio'] as const) {
      cleanup()
      expect(await show([home, us], { mode })).toEqual([])
      expect(toggle()).toBeNull()
    }
  })

  it('is left out of the built page, so hydration matches', () => {
    expect(
      renderToString(
        <Provided mode="live">
          <MarketPicker />
        </Provided>,
      ),
    ).toBe('')
  })
})
