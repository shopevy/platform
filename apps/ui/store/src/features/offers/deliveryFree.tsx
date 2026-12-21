import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { loadShipping, type ShippingSettings } from '../../api/shipping'
import { harnessSearch } from '../../harness'
import { fill, messages } from '../../messages'

const words = messages.offers.notes

type Rates = Pick<ShippingSettings, 'freeMode' | 'courierRate' | 'flatRate' | 'flatAmount' | 'ownDelivery'>

/** No order pays for delivery (shipping/rules.ts `deliveryOptions`); an own-delivery fee isn't read here, so it counts as a charge. */
export const deliveryAlwaysFree = (s: Rates): boolean => s.freeMode === 'always' || (!s.courierRate && !s.ownDelivery && (!s.flatRate || Number(s.flatAmount ?? '0') === 0))

/** Read only by a seat that may open Settings › Shipping (`shipping.configure`); a failed read shows nothing (#1957). */
export const useDeliveryFree = (canRead: boolean): boolean => {
  const [free, setFree] = useState(false)
  useEffect(() => {
    if (!canRead) return setFree(false)
    let live = true
    void loadShipping().then(
      (settings) => live && setFree(deliveryAlwaysFree(settings)),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [canRead])
  return free
}

export const DeliveryFreeNote = ({ ship }: { ship: string }) => {
  const [before = '', after = ''] = fill(words.deliveryFree, { ship }).split('{settings}')
  return (
    <p className="df-offers-note df-offers-note--warning" role="status">
      {before}
      <Link to="/settings" search={(prev) => ({ ...harnessSearch(prev), tab: 'shipping' as const })}>
        {words.deliveryFreeLink}
      </Link>
      {after}
    </p>
  )
}
