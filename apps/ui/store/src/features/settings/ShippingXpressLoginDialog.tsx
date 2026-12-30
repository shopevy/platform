import { ConfirmDialog } from '@dripfunnel/shared/ui'
import { useId, useState } from 'react'
import type { CourierLogin } from '../../api/shipping'
import { fill, messages } from '../../messages'
import { refusalIn } from '../common/refusal'

const words = messages.settings.shipping
const refusalOf = refusalIn({ ...words.refused, ...words.tokenLogin.refused })

/** As the API keeps it (apps/api/src/engine/modules/shipping/index.ts). */
const tokenShape = /^[\x21-\x7e]{16,200}$/

export interface ShippingXpressLoginDialogProps {
  name: string
  /** Connects with the token; a refusal is thrown, and the dialog stays open with what was typed. */
  onConnect: (login: CourierLogin) => Promise<void>
  onCancel: () => void
}

/** Connect Shipping Xpress: the store's own API token, checked there before anything is kept. */
export const ShippingXpressLoginDialog = ({ name, onConnect, onCancel }: ShippingXpressLoginDialogProps) => {
  const id = useId()
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const typed = token.trim()

  return (
    <ConfirmDialog
      open
      title={fill(words.login.title, { name })}
      target=""
      spaced
      consequence={words.tokenLogin.body}
      confirmLabel={busy ? words.login.connecting : words.login.confirm}
      cancelLabel={messages.settings.payments.cancel}
      blocked={typed === '' ? words.tokenLogin.missing : !tokenShape.test(typed) ? words.tokenLogin.invalid : null}
      error={error}
      onCancel={onCancel}
      onConfirm={() => {
        setError(null)
        setBusy(true)
        onConnect({ email: null, password: typed, webhookToken: null, channelId: null })
          .catch((failure: unknown) => setError(refusalOf(failure)))
          .finally(() => setBusy(false))
      }}
    >
      <p className="df-field-hint">
        <a href={words.tokenLogin.url} target="_blank" rel="noreferrer">
          {words.tokenLogin.link}
        </a>
      </p>
      <div className="df-field">
        <label htmlFor={`${id}-token`}>{words.tokenLogin.token}</label>
        <input id={`${id}-token`} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </div>
    </ConfirmDialog>
  )
}
