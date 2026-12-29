import { useId, useState } from 'react'
import { refundMethods, saveAgentSettings, shippingPayers, type AgentSettings, type ReturnPolicy } from '../../api/agents'
import { messages } from '../../messages'
import { copyText } from '../offers/copyText'
import { refusalIn } from '../common/refusal'
import '../common/switch.css'

const words = messages.settings.agents
const refusalOf = refusalIn(words.refused)

export interface AgentsTabProps {
  settings: AgentSettings
  canEdit: boolean
  onSaved: (toast: string) => void
}

type Accepted = 'unset' | 'yes' | 'no'
const acceptedOf = (r: ReturnPolicy): Accepted => (r.accepted === null ? 'unset' : r.accepted ? 'yes' : 'no')

/** AI agents (docs/api/AGENTS.md §2): whether agents may shop here, the store's MCP address, cross-store comparison, and the return policy agents read. No prototype screen yet. */
export const AgentsTab = ({ settings, canEdit, onSaved }: AgentsTabProps) => {
  const id = useId()
  const [saved, setSaved] = useState(settings)
  const [agentAccess, setAgentAccess] = useState(settings.agentAccess)
  const [crossStore, setCrossStore] = useState(settings.crossStoreListing)
  const [accepted, setAccepted] = useState<Accepted>(acceptedOf(settings.returns))
  const [days, setDays] = useState(settings.returns.windowDays?.toString() ?? '')
  const [paidBy, setPaidBy] = useState(settings.returns.shippingPaidBy ?? '')
  const [refund, setRefund] = useState(settings.returns.refundMethod ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const ro = !canEdit || busy
  const daysValid = days === '' || (/^\d{1,3}$/.test(days) && Number(days) <= 365)

  const returns = (): ReturnPolicy =>
    accepted === 'yes'
      ? { accepted: true, windowDays: days === '' ? null : Number(days), shippingPaidBy: shippingPayers.find((p) => p === paidBy) ?? null, refundMethod: refundMethods.find((m) => m === refund) ?? null }
      : { accepted: accepted === 'no' ? false : null, windowDays: null, shippingPaidBy: null, refundMethod: null }

  const save = async () => {
    setBusy(true)
    setFailure(null)
    try {
      const next = await saveAgentSettings({ agentAccess, crossStoreListing: crossStore, returns: returns() })
      setSaved(next)
      onSaved(words.saved)
    } catch (error) {
      setFailure(refusalOf(error))
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => setCopied(saved.mcpUrl ? await copyText(saved.mcpUrl) : false)

  return (
    <div className="df-set-store">
      <div>
        <h2 className="df-set-title">{words.title}</h2>
        <p className="df-set-sub">{words.sub}</p>
      </div>
      {failure && (
        <p className="df-set-failure" role="alert">
          {failure}
        </p>
      )}
      <section className="df-set-card" aria-labelledby={`${id}-access`}>
        <h2 id={`${id}-access`}>{words.access.title}</h2>
        <div className="df-set-row">
          <p className="df-set-text">{words.access.body}</p>
          <button type="button" role="switch" aria-checked={agentAccess} aria-labelledby={`${id}-access`} className="df-switch" disabled={ro} onClick={() => setAgentAccess(!agentAccess)}>
            <span aria-hidden="true" />
          </button>
        </div>
        {saved.mcpUrl && saved.agentAccess && (
          <div className="df-set-field df-set-field--wide">
            <label htmlFor={`${id}-mcp`}>{words.connect.label}</label>
            <input id={`${id}-mcp`} readOnly value={saved.mcpUrl} />
            <span className="df-set-help">{words.connect.help}</span>
            <button type="button" className="df-button" onClick={() => void copy()}>
              {words.connect.copy}
            </button>
            {copied !== null && (
              <span className="df-set-help" role="status">
                {copied ? words.connect.copied : words.connect.copyFailed}
              </span>
            )}
          </div>
        )}
      </section>
      <section className="df-set-card" aria-labelledby={`${id}-cross`}>
        <h2 id={`${id}-cross`}>{words.cross.title}</h2>
        <div className="df-set-row">
          <p className="df-set-text">{saved.partnerAllowsCrossStore ? words.cross.body : words.cross.off}</p>
          <button type="button" role="switch" aria-checked={crossStore} aria-labelledby={`${id}-cross`} className="df-switch" disabled={ro || !saved.partnerAllowsCrossStore} onClick={() => setCrossStore(!crossStore)}>
            <span aria-hidden="true" />
          </button>
        </div>
      </section>
      <section className="df-set-card" aria-labelledby={`${id}-returns`}>
        <h2 id={`${id}-returns`}>{words.returns.title}</h2>
        <p className="df-set-text">{words.returns.body}</p>
        <div className="df-set-field">
          <label htmlFor={`${id}-accepted`}>{words.returns.accepted}</label>
          <select id={`${id}-accepted`} value={accepted} disabled={ro} onChange={(e) => setAccepted(e.target.value === 'yes' ? 'yes' : e.target.value === 'no' ? 'no' : 'unset')}>
            <option value="unset">{words.returns.unset}</option>
            <option value="yes">{words.returns.yes}</option>
            <option value="no">{words.returns.no}</option>
          </select>
        </div>
        {accepted === 'yes' && (
          <>
            <div className="df-set-field">
              <label htmlFor={`${id}-days`}>{words.returns.days}</label>
              <input id={`${id}-days`} inputMode="numeric" value={days} readOnly={ro} aria-invalid={!daysValid} aria-describedby={`${id}-days-help`} onChange={(e) => setDays(e.target.value.trim())} />
              <span id={`${id}-days-help`} className="df-set-help">
                {daysValid ? words.returns.daysHelp : words.returns.daysInvalid}
              </span>
            </div>
            <div className="df-set-field">
              <label htmlFor={`${id}-paid`}>{words.returns.paidBy}</label>
              <select id={`${id}-paid`} value={paidBy} disabled={ro} onChange={(e) => setPaidBy(e.target.value)}>
                <option value="">{words.returns.unset}</option>
                {shippingPayers.map((p) => (
                  <option key={p} value={p}>
                    {words.returns.payers[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="df-set-field">
              <label htmlFor={`${id}-refund`}>{words.returns.refund}</label>
              <select id={`${id}-refund`} value={refund} disabled={ro} onChange={(e) => setRefund(e.target.value)}>
                <option value="">{words.returns.unset}</option>
                {refundMethods.map((m) => (
                  <option key={m} value={m}>
                    {words.returns.methods[m]}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </section>
      {canEdit && (
        <div className="df-set-foot">
          <button type="button" className="df-button df-button--primary" disabled={busy || !daysValid} onClick={() => void save()}>
            {words.save}
          </button>
        </div>
      )}
    </div>
  )
}
