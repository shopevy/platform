import { useEffect, useState } from 'react'
import { realClock, type Clock } from '../checkout/payments/settle'

/** An order Shiprocket Checkout took payment for is placed by its webhook through a queue, so it can take up to about a minute to read. */
export const confirmEveryMs = 2_500
export const confirmLimitMs = 90_000

/** While `waiting`, asks `refresh` again every few seconds until the limit; true until then, false once found or given up. */
export function useConfirming(waiting: boolean, refresh: () => void, clock: Clock = realClock): boolean {
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    if (!waiting) return
    let live = true
    const started = clock.now()
    const ask = async () => {
      while (live) {
        await clock.wait(confirmEveryMs)
        if (!live) return
        if (clock.now() - started >= confirmLimitMs) {
          setGaveUp(true)
          return
        }
        refresh()
      }
    }
    void ask()
    return () => {
      live = false
    }
  }, [waiting, refresh, clock])

  return waiting && !gaveUp
}
