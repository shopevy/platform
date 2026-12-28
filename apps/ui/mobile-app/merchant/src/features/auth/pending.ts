import { useSyncExternalStore } from 'react'
import type { CodeChannels, SignupCountry } from '../../api/auth'
import type { SentCode } from '../common/codeSend'

/** What the store step chose, kept so the number's step can go back to it. */
export type StoreDraft = { storeName: string; subdomain: string; country: string }

// The session a password opens before the second factor, held in memory only: it is not a signed-in session,
// and an app that is killed here wakes up signed out (session/sessionStore.ts).
export type Pending =
  | {
      step: 'second-factor'
      token: string
      method: 'app' | 'sms'
      /** Where the phone code went; null until one has. */
      sent: SentCode | null
      channels: CodeChannels
      /** Why the code sent as the step opened didn't go, and how long to wait; shown when the screen opens. */
      opening: { text: string; wait: number | null } | null
    }
  | {
      step: 'enrol'
      token: string
      /** The number, then the code texted to it, then the backup codes shown once. */
      phase: 'phone' | 'code' | 'codes'
      hint: string | null
      phone: string
      codes: string[]
      /** The full session the set-up answered with, opened once the person has saved their backup codes. */
      finalToken: string | null
    }
  | {
      /** A Google address with no account: the sign-up from the store step, then the number's while WhatsApp is on (ACCESS.md §2). */
      step: 'sign-up'
      token: string
      phase: 'store' | 'phone'
      email: string
      countries: SignupCountry[]
      shopDomain: string | null
      shopLabelSuffix?: string | null
      channels: CodeChannels
      draft: StoreDraft
      /** Where the number's code went; null until one has. */
      sent: SentCode | null
    }

export const createPendingStore = () => {
  let current: Pending | null = null
  const listeners = new Set<() => void>()
  return {
    get: (): Pending | null => current,
    set: (next: Pending | null): void => {
      current = next
      listeners.forEach((listener) => listener())
    },
    clear: (): void => {
      current = null
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type PendingStore = ReturnType<typeof createPendingStore>

export const pendingStore = createPendingStore()

export const usePending = (): Pending | null => useSyncExternalStore(pendingStore.subscribe, pendingStore.get)
