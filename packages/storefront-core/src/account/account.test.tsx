// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { later, Provided, shopAnswering } from '../../test/shop'
import { createShopClient } from '../platform/api/client'
import { shopperToken, storedShopState } from '../platform/api/tokens'
import type { RenderMode } from '../platform/store/context'
import { preloadSignInOptions, useAccount, useSignIn, type AccountPage, type SignInPage } from './account'

let signIn: SignInPage | null = null
let account: AccountPage | null = null
const SignInProbe = () => {
  signIn = useSignIn()
  return null
}
const AccountProbe = () => {
  account = useAccount()
  return null
}
const shown = <T,>(value: T | null): T => {
  if (!value) throw new Error('not rendered')
  return value
}
const show = async (probe: 'signIn' | 'account', mode: RenderMode = 'live') => {
  render(<Provided mode={mode} client={createShopClient({ state: storedShopState })}>{probe === 'signIn' ? <SignInProbe /> : <AccountProbe />}</Provided>)
  await act(async () => undefined)
}
const assign = vi.fn()
const at = (address: string) => {
  const url = new URL(address, location.origin)
  vi.stubGlobal('location', { ...location, assign, origin: url.origin, pathname: url.pathname, search: url.search })
}

beforeEach(() => at('/sign-in/'))
afterEach(() => {
  cleanup()
  signIn = null
  account = null
  localStorage.clear()
  sessionStorage.clear()
  assign.mockReset()
  vi.unstubAllGlobals()
})

const session = { sessionToken: 'sess-1', created: false }

describe('useSignIn', () => {
  it('signs in by email and password, keeps the session for this visit only without "Keep me signed in", and goes to the account', async () => {
    const asked = shopAnswering((a) => (a.query.includes('signInOptions') ? { data: { signInOptions: { email: true, phone: false } } } : { data: { signIn: session } }))
    await show('signIn')
    expect(shown(signIn).ways).toEqual({ email: true, phone: false })
    let problems = {}
    await act(async () => {
      problems = await shown(signIn).signIn({ email: 'maya', password: '', remember: false })
    })
    expect(problems).toEqual({ email: 'invalid', password: 'required' })
    await act(async () => {
      problems = await shown(signIn).signIn({ email: ' maya@example.com ', password: 'correct horse', remember: false })
    })
    expect(problems).toEqual({})
    expect(asked.find((a) => a.query.includes('signIn('))?.variables).toEqual({ email: 'maya@example.com', password: 'correct horse' })
    expect(sessionStorage.getItem('df-session')).toBe('sess-1')
    expect(localStorage.getItem('df-session')).toBeNull()
    expect(assign).toHaveBeenCalledWith('/account/')
  })

  it('says why a sign-in was refused, and goes on to ?next= once in, remembering the session when asked', async () => {
    at('/sign-in/?next=/checkout/')
    let refuse = true
    shopAnswering((a) =>
      a.query.includes('signInOptions') ? { data: { signInOptions: { email: true, phone: true } } } : refuse ? { errors: [{ message: 'no', extensions: { code: 'SIGN_IN_REFUSED' } }] } : { data: { signIn: session } },
    )
    await show('signIn')
    await act(async () => void (await shown(signIn).signIn({ email: 'maya@example.com', password: 'wrong one!', remember: true })))
    expect(shown(signIn).error).toBe('SIGN_IN_REFUSED')
    expect(shopperToken('session')).toBeUndefined()
    refuse = false
    await act(async () => void (await shown(signIn).signIn({ email: 'maya@example.com', password: 'correct horse', remember: true })))
    expect(shown(signIn).error).toBeNull()
    expect(localStorage.getItem('df-session')).toBe('sess-1')
    expect(assign).toHaveBeenCalledWith('/checkout/')
  })

  it('signs in by a mobile code: asks for it, then proves it, and never follows ?next= off the shop', async () => {
    at('/sign-in/?next=//evil.example/')
    const asked = shopAnswering((a) =>
      a.query.includes('signInOptions') ? { data: { signInOptions: { email: true, phone: true } } } : a.query.includes('requestSignInCode') ? { data: { requestSignInCode: true } } : { data: { verifySignInCode: { ...session, created: true } } },
    )
    await show('signIn')
    let problems = {}
    await act(async () => {
      problems = await shown(signIn).sendCode({ channel: 'phone', to: '12' })
    })
    expect(problems).toEqual({ to: 'invalid' })
    await act(async () => void (await shown(signIn).sendCode({ channel: 'phone', to: '+91 98765 43210' })))
    expect(shown(signIn).sent).toEqual({ channel: 'phone', to: '+91 98765 43210' })
    expect(asked.find((a) => a.query.includes('requestSignInCode'))?.variables).toEqual({ channel: 'PHONE', to: '+91 98765 43210' })
    await act(async () => {
      problems = await shown(signIn).verify({ code: '12a', remember: true })
    })
    expect(problems).toEqual({ code: 'invalid' })
    await act(async () => void (await shown(signIn).verify({ code: '123456', remember: true })))
    expect(asked.find((a) => a.query.includes('verifySignInCode'))?.variables).toEqual({ channel: 'PHONE', to: '+91 98765 43210', code: '123456', name: null, password: null })
    expect(assign).toHaveBeenCalledWith('/account/')
  })

  it('creates an account, or sets a new password, with an email code, a name and a password of at least 10 characters', async () => {
    const asked = shopAnswering((a) => (a.query.includes('requestSignInCode') ? { data: { requestSignInCode: true } } : a.query.includes('signInOptions') ? { data: { signInOptions: { email: true, phone: true } } } : { data: { verifySignInCode: { ...session, created: true } } }))
    await show('signIn')
    await act(async () => void (await shown(signIn).sendCode({ channel: 'email', to: 'maya@example.com' })))
    let problems = {}
    await act(async () => {
      problems = await shown(signIn).verify({ code: '123456', name: ' ', password: 'short', remember: true })
    })
    expect(problems).toEqual({ name: 'required', password: 'invalid' })
    await act(async () => void (await shown(signIn).verify({ code: '123456', name: 'Maya Chen', password: 'a long password', remember: true })))
    expect(asked.find((a) => a.query.includes('verifySignInCode'))?.variables).toEqual({ channel: 'EMAIL', to: 'maya@example.com', code: '123456', name: 'Maya Chen', password: 'a long password' })
    act(() => shown(signIn).restart())
    expect(shown(signIn).sent).toBeNull()
  })

  it('counts the shop as email only until it answers, then as it answers; a preview shows both ways', async () => {
    const options = later<unknown>()
    shopAnswering(() => options.promise)
    await show('signIn')
    expect(shown(signIn).ways).toEqual({ email: true, phone: false })
    await act(async () => options.settle({ data: { signInOptions: { email: true, phone: true } } }))
    expect(shown(signIn).ways).toEqual({ email: true, phone: true })
    cleanup()
    await show('signIn', 'preview')
    expect(shown(signIn).ways).toEqual({ email: true, phone: true })
  })

  // #1490: a page drew an email-only form before it knew the store's setting, then redrew; a theme holds its form until this is true.
  it('says the ways are not known until the shop answers, and then known, so a theme draws its form once', async () => {
    const options = later<unknown>()
    shopAnswering(() => options.promise)
    await show('signIn')
    expect(shown(signIn).waysKnown).toBe(false)
    await act(async () => options.settle({ data: { signInOptions: { email: false, phone: true } } }))
    expect(shown(signIn).waysKnown).toBe(true)
    expect(shown(signIn).ways).toEqual({ email: false, phone: true })
  })

  it('waits on the ways asked before the page rendered, without asking twice, and asks again when that failed', async () => {
    const open = async (answer: () => unknown) => {
      const asked = shopAnswering(answer)
      const client = createShopClient({ state: storedShopState })
      preloadSignInOptions(client)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
      render(<Provided mode="live" client={client}><SignInProbe /></Provided>)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
      return asked
    }
    const ways = { data: { signInOptions: { email: false, phone: true } } }
    expect(await open(() => ways)).toHaveLength(1)
    expect(shown(signIn).ways).toEqual({ email: false, phone: true })
    cleanup()
    let calls = 0
    const asked = await open(() => ((calls += 1) === 1 ? { errors: [{ message: 'no', extensions: { code: 'RATE_LIMITED' } }] } : ways))
    expect(asked).toHaveLength(2)
    expect(shown(signIn).ways).toEqual({ email: false, phone: true })
  })

  it('knows the ways at once on a preview, which never asks, and when the shop cannot be asked, as email only, so no page waits for ever', async () => {
    shopAnswering(() => ({ data: {} }))
    await show('signIn', 'preview')
    expect([shown(signIn).waysKnown, shown(signIn).ways]).toEqual([true, { email: true, phone: true }])
    cleanup()
    shopAnswering(() => ({ errors: [{ message: 'down', extensions: { code: 'UNAVAILABLE' } }] }))
    await show('signIn')
    expect([shown(signIn).waysKnown, shown(signIn).ways]).toEqual([true, { email: true, phone: false }])
  })

  it('asks the Shop API nothing on a preview, where nobody signs in', async () => {
    const asked = shopAnswering(() => ({ data: {} }))
    await show('signIn', 'preview')
    expect(shown(signIn).previewOnly).toBe(true)
    await act(async () => void (await shown(signIn).signIn({ email: 'maya@example.com', password: 'correct horse', remember: true })))
    expect(shown(signIn).error).toBe('NOT_IN_PREVIEW')
    expect(asked).toHaveLength(0)
  })
})

const raw = { id: 'cu-1', name: 'Maya Chen', email: 'maya@example.com', phone: null, emailVerified: true, phoneVerified: false, addresses: [{ id: 'a-1', name: 'Maya Chen', line1: '88 Neil Ave', line2: null, city: 'Columbus', region: 'OH', postalCode: '43215', country: 'US', phone: null, isDefault: true }] }

describe('useAccount', () => {
  it('is signed out without a session, and on a preview, asking nothing', async () => {
    const asked = shopAnswering(() => ({ data: { account: raw } }))
    await show('account')
    expect(shown(account).status).toBe('signedOut')
    cleanup()
    sessionStorage.setItem('df-session', 'sess-1')
    await show('account', 'preview')
    expect(shown(account).status).toBe('signedOut')
    expect(asked).toHaveLength(0)
  })

  it('reads the signed-in shopper’s details and addresses, and is signed out once the session has ended', async () => {
    sessionStorage.setItem('df-session', 'sess-1')
    let ended = false
    const asked = shopAnswering(() => ({ data: { account: ended ? null : raw, store: { markets: [{ countries: ['US', 'CA'] }, { countries: ['US'] }] } } }))
    await show('account')
    expect(asked.map((a) => a.query.includes('account {'))).toEqual([true])
    expect(shown(account).countries).toEqual(['US', 'CA'])
    expect(shown(account)).toMatchObject({ status: 'ready', account: { name: 'Maya Chen', email: 'maya@example.com', emailVerified: true, addresses: [{ id: 'a-1', line1: '88 Neil Ave', line2: '', isDefault: true }] } })
    ended = true
    await act(async () => shown(account).retry())
    expect(shown(account).status).toBe('signedOut')
  })

  it('renames, saves an address after core’s checks, removes one, each asking the account again; a refusal is kept', async () => {
    sessionStorage.setItem('df-session', 'sess-1')
    let refuse = false
    const asked = shopAnswering((a) => (a.query.includes('account {') ? { data: { account: raw } } : refuse ? { errors: [{ message: 'no', extensions: { code: 'TOO_MANY' } }] } : { data: { updateAccount: true, saveAddress: 'a-2', deleteAddress: true } }))
    await show('account')
    await act(async () => void (await shown(account).rename(' Maya ')))
    expect(asked.find((a) => a.query.includes('updateAccount'))?.variables).toEqual({ name: 'Maya' })
    const draft = { name: 'Maya Chen', line1: '1 Main St', line2: '', city: 'Austin', region: 'TX', postalCode: '7870', country: 'US', phone: '+15551234567' }
    let problems: unknown = null
    await act(async () => {
      problems = await shown(account).saveAddress({ id: null, address: draft, isDefault: false })
    })
    expect(problems).toEqual({ postalCode: 'invalid' })
    await act(async () => {
      problems = await shown(account).saveAddress({ id: null, address: { ...draft, postalCode: '78701', phone: '(555) 123-4567' }, isDefault: false })
    })
    expect(problems).toEqual({ phone: 'invalid' })
    await act(async () => {
      problems = await shown(account).saveAddress({ id: null, address: { ...draft, postalCode: '78701', phone: '' }, isDefault: false })
    })
    expect(problems).toEqual({ phone: 'required' })
    await act(async () => {
      problems = await shown(account).saveAddress({ id: null, address: { ...draft, postalCode: '78701' }, isDefault: true })
    })
    expect(problems).toEqual({})
    expect(asked.find((a) => a.query.includes('saveAddress'))?.variables).toEqual({ id: null, isDefault: true, address: { name: 'Maya Chen', line1: '1 Main St', line2: null, city: 'Austin', region: 'TX', postalCode: '78701', country: 'US', phone: '+15551234567', latitude: null, longitude: null } })
    await act(async () => void (await shown(account).saveAddress({ id: null, address: { ...draft, postalCode: '78701', phone: '+91 90647-79543' }, isDefault: false })))
    expect(asked.filter((a) => a.query.includes('saveAddress')).at(-1)?.variables).toMatchObject({ address: { phone: '+919064779543' } })
    refuse = true
    await act(async () => void (await shown(account).removeAddress('a-1')))
    expect(shown(account).error).toEqual({ code: 'TOO_MANY', of: 'addresses' })
    expect(asked.filter((a) => a.query.includes('account {')).length).toBeGreaterThanOrEqual(3)
  })

  it('reads and saves an address’s label, refuses a bad one before asking, and leaves it alone when making the address the default', async () => {
    sessionStorage.setItem('df-session', 'sess-1')
    const labelled = { ...raw, addresses: [{ ...raw.addresses[0], label: { kind: 'OTHER', name: "Mom's place" } }, { ...raw.addresses[0], id: 'a-2', isDefault: false, label: null }] }
    const asked = shopAnswering((a) => (a.query.includes('account {') ? { data: { account: labelled } } : { data: { saveAddress: 'a-3' } }))
    await show('account')
    expect(shown(account).account?.addresses.map((a) => a.label)).toEqual([{ kind: 'other', name: "Mom's place" }, null])
    const draft = { name: 'Maya Chen', line1: '1 Main St', line2: '', city: 'Austin', region: 'TX', postalCode: '78701', country: 'US', phone: '+15551234567' }
    let problems: unknown = null
    for (const label of [{ kind: 'home' as const, name: 'Flat' }, { kind: 'other' as const, name: 'x'.repeat(25) }]) {
      await act(async () => {
        problems = await shown(account).saveAddress({ id: null, address: draft, isDefault: false, label })
      })
      expect(problems).toEqual({ label: 'invalid' })
    }
    expect(asked.some((a) => a.query.includes('saveAddress'))).toBe(false)
    await act(async () => {
      problems = await shown(account).saveAddress({ id: null, address: draft, isDefault: false, label: { kind: 'other', name: '  Gym ' } })
    })
    expect(problems).toEqual({})
    expect(asked.find((a) => a.query.includes('saveAddress'))?.variables).toMatchObject({ address: { line1: '1 Main St', label: { kind: 'OTHER', name: 'Gym' } } })
    await act(async () => void (await shown(account).saveAddress({ id: 'a-1', address: draft, isDefault: false, label: null })))
    expect(asked.filter((a) => a.query.includes('saveAddress')).at(-1)?.variables).toMatchObject({ address: { label: null } })
    // Make default leaves the label out, so the Shop API keeps the one it has.
    await act(async () => void (await shown(account).makeDefault('a-1')))
    expect(asked.filter((a) => a.query.includes('saveAddress')).at(-1)?.variables).not.toHaveProperty('address.label')
  })

  it('makes a saved address the default as it was saved, and keeps the Shop API’s refusal to show', async () => {
    sessionStorage.setItem('df-session', 'sess-1')
    // Saved before today's checks: no state, which core would now ask for.
    const old = { ...raw, addresses: [{ ...raw.addresses[0], id: 'a-2', region: null, isDefault: false, latitude: 39.9991, longitude: -83.0076 }] }
    let refuse = false
    const asked = shopAnswering((a) => (a.query.includes('account {') ? { data: { account: old } } : refuse ? { errors: [{ message: 'no', extensions: { code: 'INVALID_INPUT' } }] } : { data: { saveAddress: 'a-2' } }))
    await show('account')
    let made = false
    await act(async () => {
      made = await shown(account).makeDefault('a-2')
    })
    expect(made).toBe(true)
    expect(asked.find((a) => a.query.includes('saveAddress'))?.variables).toEqual({ id: 'a-2', isDefault: true, address: { name: 'Maya Chen', line1: '88 Neil Ave', line2: null, city: 'Columbus', region: null, postalCode: '43215', country: 'US', phone: null, latitude: 39.9991, longitude: -83.0076 } })
    refuse = true
    await act(async () => {
      made = await shown(account).makeDefault('a-2')
    })
    expect(made).toBe(false)
    expect(shown(account).error).toEqual({ code: 'INVALID_INPUT', of: 'addresses' })
  })

  it('says which part a refusal came from, and is signed out when the session ended during a change', async () => {
    sessionStorage.setItem('df-session', 'sess-1')
    let code = 'INVALID_INPUT'
    shopAnswering((a) => (a.query.includes('account {') ? { data: { account: raw } } : { errors: [{ message: 'no', extensions: { code } }] }))
    await show('account')
    await act(async () => void (await shown(account).rename('Maya')))
    expect(shown(account).error).toEqual({ code: 'INVALID_INPUT', of: 'details' })
    code = 'SIGNED_OUT'
    await act(async () => void (await shown(account).removeAddress('a-1')))
    expect(shopperToken('session')).toBeUndefined()
    expect(shown(account).status).toBe('signedOut')
  })

  describe('the mobile number', () => {
    const answeringWith = (options: { phone: boolean }, state: { account: typeof raw; refuse: string | null }) =>
      shopAnswering((a) => {
        if (a.query.includes('account {')) return { data: { account: state.account, signInOptions: options } }
        return state.refuse ? { errors: [{ message: 'no', extensions: { code: state.refuse } }] } : { data: { requestPhoneCode: true, confirmPhone: true } }
      })
    const accountReads = (asked: { query: string }[]) => asked.filter((a) => a.query.includes('account {')).length

    it('is offered only where the shop signs in by mobile', async () => {
      sessionStorage.setItem('df-session', 'sess-1')
      answeringWith({ phone: false }, { account: raw, refuse: null })
      await show('account')
      expect(shown(account).phoneAllowed).toBe(false)
      cleanup()
      answeringWith({ phone: true }, { account: raw, refuse: null })
      await show('account')
      expect(shown(account).phoneAllowed).toBe(true)
      expect(shown(account).phoneCodeFor).toBeNull()
    })

    it('checks the number and the code before asking anything', async () => {
      sessionStorage.setItem('df-session', 'sess-1')
      const asked = answeringWith({ phone: true }, { account: raw, refuse: null })
      await show('account')
      const before = asked.length
      let problems: unknown = null
      await act(async () => {
        problems = await shown(account).sendPhoneCode('  ')
      })
      expect(problems).toEqual({ to: 'required' })
      await act(async () => {
        problems = await shown(account).sendPhoneCode('98450 22113')
      })
      expect(problems).toEqual({ to: 'invalid' })
      await act(async () => {
        problems = await shown(account).confirmPhone('123456')
      })
      expect(problems).toEqual({})
      expect(asked).toHaveLength(before)
    })

    it('texts a code to the new number, keeps the account as it is, then saves the number once the code is entered and reads the account again', async () => {
      sessionStorage.setItem('df-session', 'sess-1')
      const asked = answeringWith({ phone: true }, { account: raw, refuse: null })
      await show('account')
      let sent: unknown = null
      await act(async () => {
        sent = await shown(account).sendPhoneCode(' +91 98450 22113 ')
      })
      expect(sent).toEqual({})
      expect(asked.find((a) => a.query.includes('requestPhoneCode'))?.variables).toEqual({ to: '+91 98450 22113' })
      expect(shown(account).phoneCodeFor).toBe('+91 98450 22113')
      expect(shown(account).account?.phone).toBeNull()
      expect(accountReads(asked)).toBe(1)
      let problems: unknown = null
      await act(async () => {
        problems = await shown(account).confirmPhone('12')
      })
      expect(problems).toEqual({ code: 'invalid' })
      expect(asked.some((a) => a.query.includes('confirmPhone'))).toBe(false)
      await act(async () => {
        problems = await shown(account).confirmPhone(' 123456 ')
      })
      expect(problems).toEqual({})
      expect(asked.find((a) => a.query.includes('confirmPhone'))?.variables).toEqual({ to: '+91 98450 22113', code: '123456' })
      expect(shown(account).phoneCodeFor).toBeNull()
      expect(accountReads(asked)).toBe(2)
    })

    it('keeps each refusal, as the mobile number’s, and the code that waits after a wrong one', async () => {
      sessionStorage.setItem('df-session', 'sess-1')
      const state = { account: raw, refuse: null as string | null }
      answeringWith({ phone: true }, state)
      await show('account')
      state.refuse = 'RATE_LIMITED'
      let answer: unknown = {}
      await act(async () => {
        answer = await shown(account).sendPhoneCode('+919845022113')
      })
      expect(answer).toBeNull()
      expect(shown(account).error).toEqual({ code: 'RATE_LIMITED', of: 'phone' })
      expect(shown(account).phoneCodeFor).toBeNull()
      state.refuse = null
      await act(async () => void (await shown(account).sendPhoneCode('+919845022113')))
      expect(shown(account).error).toBeNull()
      state.refuse = 'CODE_REFUSED'
      await act(async () => {
        answer = await shown(account).confirmPhone('000000')
      })
      expect(answer).toBeNull()
      expect(shown(account).error).toEqual({ code: 'CODE_REFUSED', of: 'phone' })
      expect(shown(account).phoneCodeFor).toBe('+919845022113')
      await act(async () => shown(account).cancelPhone())
      expect(shown(account).phoneCodeFor).toBeNull()
      expect(shown(account).error).toBeNull()
    })

    it('is signed out when the session ended before the number was saved', async () => {
      sessionStorage.setItem('df-session', 'sess-1')
      const state = { account: raw, refuse: null as string | null }
      answeringWith({ phone: true }, state)
      await show('account')
      state.refuse = 'SIGNED_OUT'
      await act(async () => void (await shown(account).sendPhoneCode('+919845022113')))
      expect(shopperToken('session')).toBeUndefined()
      expect(shown(account).status).toBe('signedOut')
    })
  })

  it('signs out: ends the session on the server, forgets it here, and goes home', async () => {
    localStorage.setItem('df-session', 'sess-1')
    const asked = shopAnswering((a) => (a.query.includes('signOut') ? { data: { signOut: true } } : { data: { account: raw } }))
    await show('account')
    await act(async () => shown(account).signOut())
    expect(asked.some((a) => a.query.includes('signOut'))).toBe(true)
    expect(shopperToken('session')).toBeUndefined()
    expect(assign).toHaveBeenCalledWith('/')
  })
})
