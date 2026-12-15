import { ConfirmDialog, copyText } from '@dripfunnel/shared/ui'
import { useCallback, useEffect, useId, useState } from 'react'
import { connectFastrr, disconnectFastrr, type FastrrConnection } from '../../api/payments'
import { fill, messages } from '../../messages'
import { refusalIn } from '../common/refusal'

const words = messages.settings.payments
const own = words.fastrr
const refusalOf = refusalIn(own.refused)

type Read = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; connection: FastrrConnection | null }

interface KeysForm {
  apiKey: string
  secretKey: string
  error: string | null
}

export interface FastrrCardProps {
  read: () => Promise<FastrrConnection | null>
  /** `payments.configure`, the Owner's: anyone else reads nothing here. */
  canConfigure: boolean
  canEdit: boolean
  onChanged: (toast: string) => void
}

/** Settings › Payment setup › Shiprocket Checkout (Fastrr): its own keys, pasted as Razorpay's are; India only. */
export const FastrrCard = ({ read, canConfigure, canEdit, onChanged }: FastrrCardProps) => {
  const id = useId()
  const [state, setState] = useState<Read>({ kind: 'loading' })
  const [keys, setKeys] = useState<KeysForm | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)

  const load = useCallback(() => {
    if (!canConfigure) return () => undefined
    let live = true
    setState({ kind: 'loading' })
    void read().then(
      (connection) => live && setState({ kind: 'ready', connection }),
      () => live && setState({ kind: 'error' }),
    )
    return () => {
      live = false
    }
  }, [read, canConfigure])
  useEffect(load, [load])

  const save = async (form: KeysForm) => {
    setKeys({ ...form, error: null })
    setBusy(true)
    try {
      await connectFastrr(form.apiKey.trim(), form.secretKey.trim())
      setKeys(null)
      onChanged(own.connected)
    } catch (error) {
      setKeys({ ...form, error: refusalOf(error) })
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setNote(null)
    try {
      await disconnectFastrr()
      onChanged(fill(words.disconnected, { name: own.title }))
    } catch (error) {
      setNote(refusalOf(error))
    } finally {
      setBusy(false)
    }
  }

  const button = (label: string, aria: string, onClick: () => void) => (
    <button key={label} type="button" className="df-button df-button--small" disabled={busy} aria-label={fill(aria, { name: own.title })} onClick={onClick}>
      {label}
    </button>
  )
  const openKeys = () => {
    setNote(null)
    setKeys({ apiKey: '', secretKey: '', error: null })
  }

  const body = () => {
    if (!canConfigure) return <p className="df-set-note">{own.denied}</p>
    if (state.kind === 'loading')
      return (
        <p className="df-set-note" role="status">
          {own.loading}
        </p>
      )
    if (state.kind === 'error')
      return (
        <div role="alert">
          <p className="df-set-failure">{own.error}</p>
          <button type="button" className="df-button df-button--small" onClick={load}>
            {own.retry}
          </button>
        </div>
      )
    const c = state.connection
    return (
      <ul className="df-ops-rows">
        <li className="df-ops-row">
          <span className="df-ops-mark" aria-hidden="true">
            {own.title.slice(0, 2).toUpperCase()}
          </span>
          <span className="df-ops-text">
            <strong>{own.title}</strong>
            <span>{own.desc}</span>
            {c && <span>{fill(own.keyHint, { hint: c.keyHint })}</span>}
            {c?.webhookUrl && (
              <span className="df-ops-webhook">
                {own.webhook} <code>{c.webhookUrl}</code>{' '}
                <button type="button" className="df-button df-button--small" aria-label={own.copyName} onClick={() => void copyText(c.webhookUrl).then(setCopied)}>
                  {own.copy}
                </button>
              </span>
            )}
            {copied !== null && (
              <span className={copied ? 'df-set-help' : 'df-set-problem'} role="status">
                {copied ? own.copied : own.copyFailed}
              </span>
            )}
          </span>
          <span className={`df-ops-status df-ops-status--${c ? 'ok' : 'off'}`}>{c ? own.status.live : own.status.off}</span>
          {canEdit && (c ? [button(words.changeKeys, words.changeKeysName, openKeys), button(words.disconnect, words.disconnectName, () => setAsking(true))] : button(words.connect, words.connectName, openKeys))}
        </li>
      </ul>
    )
  }

  const connected = state.kind === 'ready' && state.connection !== null

  return (
    <section className="df-set-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{own.title}</h2>
      <p className="df-set-lede">{own.sub}</p>
      {note && (
        <p className="df-set-failure" role="alert">
          {note}
        </p>
      )}
      {body()}
      {asking && (
        <ConfirmDialog
          open
          title={fill(words.disconnectName, { name: own.title }) + '?'}
          target={own.title}
          consequence={own.disconnectBody}
          confirmLabel={words.disconnect}
          cancelLabel={words.cancel}
          danger
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            void disconnect()
          }}
        />
      )}
      {keys && (
        <ConfirmDialog
          open
          title={fill(connected ? words.changeKeysName : words.connectName, { name: own.title })}
          target=""
          consequence={own.keysBody}
          confirmLabel={words.connect}
          cancelLabel={words.cancel}
          blocked={keys.apiKey.trim() !== '' && keys.secretKey.trim() !== '' ? null : words.keysMissing}
          error={keys.error}
          onCancel={() => setKeys(null)}
          onConfirm={() => void save(keys)}
        >
          {(['apiKey', 'secretKey'] as const).map((name) => (
            <div key={name} className="df-field">
              <label htmlFor={`${id}-${name}`}>{own.fields[name]}</label>
              <input
                id={`${id}-${name}`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={keys[name]}
                onChange={(event) => setKeys({ ...keys, [name]: event.target.value })}
              />
            </div>
          ))}
        </ConfirmDialog>
      )}
    </section>
  )
}
