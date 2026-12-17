'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAccount, type SavedAddress } from '../account/account'
import type { CartAddress } from '../cart/cart'
import { useStorefront } from '../platform/store/context'
import { Choices, Form } from '../ui/headless/form'
import { addressProblems, compact, samePlace } from './address'
import { addressDraft, type CheckoutPage } from './checkout'

// The delivery address step's saved address (storefront ARCHITECTURE §2.1, #2037): the theme gives the form it stands in for.

const asCartAddress = ({ name, line1, line2, city, region, postalCode, country, phone, pin }: SavedAddress): CartAddress => ({ name, line1, line2, city, region, postalCode, country, phone, pin: pin ?? null })

const sameDelivery = (cart: CartAddress, saved: SavedAddress) => {
  const held = addressDraft(cart, cart.country)
  return samePlace(held, saved) && held.name.trim() === saved.name.trim() && compact(held.phone) === compact(saved.phone)
}

export type SavedAddressChoiceProps = {
  checkout: CheckoutPage
  /** The theme's address form, given the address it starts from: the cart's, or null for an empty one. */
  children: (start: CartAddress | null) => ReactNode
  /** The theme's Continue, a SubmitButton. */
  submit: ReactNode
  className?: string
  choicesClassName?: string
  choiceClassName?: string
  textClassName?: string
  nameClassName?: string
  addressClassName?: string
  differentClassName?: string
}

/** The shopper's saved address, selected, with "Use a different address"; the theme's form when there's none to offer. */
export const SavedAddressChoice = ({ checkout, children, submit, className, choicesClassName, choiceClassName, textClassName, nameClassName, addressClassName, differentClassName }: SavedAddressChoiceProps) => {
  const { locale, t } = useStorefront()
  const account = useAccount()
  const [different, setDifferent] = useState(false)
  const form = useRef<HTMLDivElement>(null)
  // The button pressed is gone, so focus goes on to the form that replaced it.
  useEffect(() => {
    if (different) form.current?.querySelector<HTMLElement>('select, input')?.focus()
  }, [different])

  if (account.status === 'loading') return null
  const addresses = account.account?.addresses ?? []
  const first = addresses.find((a) => a.isDefault) ?? addresses[0]
  const saved = first && checkout.countries.includes(first.country) ? first : null
  const held = checkout.cart?.shippingAddress ?? null
  const other = held && !(saved && sameDelivery(held, saved)) ? held : null
  const complete = saved !== null && Object.keys(addressProblems(saved)).length === 0

  if (!saved || !complete || other || different) return <div ref={form}>{children(other ?? (saved && !complete ? asCartAddress(saved) : null))}</div>

  const countryName = new Intl.DisplayNames([locale], { type: 'region' }).of(saved.country)
  const label = saved.label?.kind === 'home' ? t('address.home') : saved.label?.kind === 'work' ? t('address.work') : saved.label?.name || t('address.saved')
  return (
    <Form className={className} onSubmit={() => void checkout.saveAddress(saved)}>
      <Choices
        legend={t('checkout.address')}
        value={saved.id}
        onChange={() => undefined}
        className={choicesClassName}
        optionClassName={choiceClassName}
        options={[
          {
            value: saved.id,
            content: (
              <span className={textClassName}>
                <span className={nameClassName}>{label}</span>
                <span className={addressClassName}>{[saved.line1, saved.line2, saved.city, saved.region, saved.postalCode, countryName].filter(Boolean).join(', ')}</span>
              </span>
            ),
          },
        ]}
      />
      <div>
        <button type="button" className={differentClassName} onClick={() => setDifferent(true)}>
          {t('address.useDifferent')}
        </button>
      </div>
      {submit}
    </Form>
  )
}
