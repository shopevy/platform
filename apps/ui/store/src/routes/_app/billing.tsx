import { optionalParam } from '@dripfunnel/shared/search'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { BillingPage } from '../../features/billing/BillingPage'

// `stripe_session` (a plan payment, #1943) and `stripe_card` (a card change, #1949) are the Checkout sessions Stripe comes
// back with, each confirmed once and then dropped from the address.
const session = optionalParam(z.string().regex(/^cs_(live|test)_[A-Za-z0-9]+$/))
export const Route = createFileRoute('/_app/billing')({ validateSearch: z.looseObject({ stripe_session: session, stripe_card: session }), component: BillingPage })
