import { isApiError } from '@dripfunnel/shared/graphql'
import { ConfirmDialog, type ConfirmDialogProps } from '@dripfunnel/shared/ui'
import { formatMoney } from '@dripfunnel/shared/format'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { loadAllMarkets, type Market } from '../../api/markets'
import { uploadPhoto } from '../../api/productEditor'
import { changeMainCurrency, loadTranslationProgress, saveCurrencies, saveLanguages, saveStoreInfo, type StoreInfo, type StoreInfoInput, type StoreLocale } from '../../api/settings'
import { fill, formatCount, formatDay, formatList, locale, messages } from '../../messages'
import { AssetImage } from '../common/AssetImage'
import { languageName } from '../common/languageName'
import { PhoneInput } from '../common/PhoneInput'
import { SearchSelect } from '../common/SearchSelect'
import '../common/switch.css'

const words = messages.settings.store

type Ask = Omit<ConfirmDialogProps, 'open' | 'onCancel' | 'cancelLabel'>
type Currency = StoreLocale['currencies'][number]

/** Words the API's refusal codes come back as, with the plan's own figure where it gave one. */
export const refusalText = (error: unknown): string => {
  if (!isApiError(error)) return words.refused.other
  if (error.code === 'PLAN_LIMIT') {
    const limit = typeof error.details['limit'] === 'number' ? error.details['limit'] : null
    const key = error.details['key'] === 'languages' ? 'languages' : 'currencies'
    return limit === null ? words.refused.PLAN_LIMIT : fill(words.planLimit[key], { count: formatCount(limit) })
  }
  const text = (words.refused as Record<string, string>)[error.code]
  return text ? fill(text, Object.fromEntries(Object.entries(error.details).filter((d): d is [string, string] => typeof d[1] === 'string'))) : words.refused.other
}

/** The refusals that are the tax id's own, shown under its field (#1865). */
const taxRefusals = new Set(['INVALID_TAX_ID', 'INVALID_GSTIN_STATE', 'INVALID_GSTIN_CHECK', 'GSTIN_OTHER_STATE'])

/** The card as typed: the next order number stays text until saved, so it can be cleared and retyped. */
export type StoreInfoForm = Omit<StoreInfoInput, 'nextOrderNumber'> & { nextOrderNumber: string }

export const formOf = (i: StoreInfo): StoreInfoForm => ({
  name: i.name,
  legalName: i.legalName ?? '',
  description: i.description ?? '',
  logoAssetId: i.logoAssetId,
  address: { street: i.address?.street ?? '', city: i.address?.city ?? '', postal: i.address?.postal ?? '', region: i.address?.region ?? '' },
  contactEmail: i.contactEmail ?? '',
  contactPhone: i.contactPhone ?? '',
  taxId: i.taxId ?? '',
  timeZone: i.timeZone,
  unitSystem: i.unitSystem,
  orderPrefix: i.orderPrefix ?? '',
  nextOrderNumber: i.nextOrderNumber,
})

/** The address and tax id fields' names in the home country's own words (SetStore, CATALOG fact 36). */
const labelsFor = (country: string | null) => (country === 'IN' ? words.country.IN : country === 'US' ? words.country.US : words.country.other)

/** Every zone the browser knows, each with its time now, the store's own first among them. */
const zones = (current: string): { value: string; label: string }[] => {
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [current]
  const now = new Date()
  return [...new Set([current, ...all])].map((z) => {
    const time = (() => {
      try {
        return new Intl.DateTimeFormat(locale, { timeZone: z, hour: '2-digit', minute: '2-digit' }).format(now)
      } catch {
        return ''
      }
    })()
    return { value: z, label: time ? `${z.replaceAll('_', ' ')} · ${time}` : z }
  })
}

/** "₹100.00 → $1.99": the API's worked example for that currency and rounding (CATALOG O5); the UI only formats it. */
export const example = (to: string, rounding: Currency['rounding'], examples: StoreLocale['examples']): string | null => {
  const e = examples.find((x) => x.currency === to)
  const result = e && (rounding === 'ends-99' ? e.ends99 : rounding === 'nearest' ? e.nearest : e.none)
  if (!e || !result) return null
  const shown = `${formatMoney({ amount: Number(e.from.amount), currency: e.from.currency }, locale)} → ${formatMoney({ amount: Number(result.amount), currency: to }, locale)}`
  // Dated by the rates this example used, which the API sends with it.
  return e.publishedOn ? fill(words.rates, { example: shown, date: formatDay(e.publishedOn) }) : fill(words.ratesUndated, { example: shown })
}

/** Every currency with a reference rate but the main one: what the main currency can change to (#1825). */
const mainChoices = (l: StoreLocale) => [...new Set(l.examples.map((e) => e.currency))].filter((c) => c !== l.pricingCurrency).sort()

/** As the API rounds a change of main currency: that currency's own rounding when it converted, else to the nearest whole. */
const mainRounding = (to: string, saved: readonly Currency[]): Currency['rounding'] => saved.find((c) => c.code === to && c.mode === 'convert')?.rounding ?? 'nearest'

/** Currencies the store can add: every one with a reference rate (the API's examples), as converting needs a rate. */
const addableCurrencies = (l: StoreLocale, list: readonly Currency[]) => l.examples.map((e) => e.currency).filter((c, i, all) => all.indexOf(c) === i && c !== l.pricingCurrency && !list.some((x) => x.code === c)).sort()

export interface StoreInfoTabProps {
  info: StoreInfo
  locale: StoreLocale
  canEdit: boolean
  onSaved: (toast: string) => void
  /** A new main currency changes every price on the tab, so the tab reads everything again. */
  onMainChanged: (toast: string) => void
}

/** SetStore: the store's details, then its currencies, then its languages, each card saving on its own. */
export const StoreInfoTab = ({ info, locale: loc, canEdit, onSaved, onMainChanged }: StoreInfoTabProps) => {
  const id = useId()
  // What each card last saved: a save moves its own card's line only, so edits in the others stay as typed.
  const [saved, setSaved] = useState(() => formOf(info))
  const [savedCurrencies, setSavedCurrencies] = useState(() => loc.currencies.filter((c) => c.status === 'active'))
  const [savedLanguages, setSavedLanguages] = useState(() => loc.languages.filter((l) => l.status === 'active').map((l) => l.code))
  const [form, setForm] = useState<StoreInfoForm>(saved)
  const [infoProblem, setInfoProblem] = useState<{ field: 'name' | 'next' | 'taxId'; text: string } | null>(null)
  const taxInput = useRef<HTMLInputElement>(null)
  const [logoProblem, setLogoProblem] = useState<string | null>(null)
  const [currencies, setCurrencies] = useState<Currency[]>(savedCurrencies)
  const [languages, setLanguages] = useState<string[]>(savedLanguages)
  const pausedLanguages = useMemo(() => new Set(loc.languages.filter((l) => l.pausedByPlan).map((l) => l.code)), [loc.languages])
  const [progress, setProgress] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<'info' | 'currencies' | 'languages' | 'logo' | null>(null)
  const [failure, setFailure] = useState<{ card: 'info' | 'currencies' | 'languages'; text: string } | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)
  const saveCurrenciesButton = useRef<HTMLButtonElement>(null)
  const [changingMain, setChangingMain] = useState<{ error: string | null } | null>(null)
  const ro = !canEdit
  // Built once a zone: every keystroke elsewhere re-renders, and ~400 formatters each time is slow.
  const zoneOptions = useMemo(() => zones(form.timeZone), [form.timeZone])
  const labels = labelsFor(info.country)
  // A GSTIN is 15 characters; spaces from a paste are dropped first, so the browser's limit doesn't cut it (#1865).
  const gstin = info.country === 'IN'
  const main = loc.mainLanguage ?? languages[0] ?? ''

  const counted = savedLanguages.filter((c) => c !== main)
  useEffect(() => {
    let live = true
    void loadTranslationProgress(counted).then(
      (all) =>
        live &&
        setProgress(Object.fromEntries(counted.map((code) => {
          const p = all.get(code)
          return [code, p ? fill(words.translated, { done: formatCount(p.products - p.untranslated), count: formatCount(p.products) }) : words.progressFailed]
        }))),
      () => live && setProgress(Object.fromEntries(counted.map((code) => [code, words.progressFailed]))),
    )
    return () => {
      live = false
    }
    // Read again only when the saved languages change; a language just added has nothing translated yet.
  }, [counted.join()])

  const dirtyInfo = JSON.stringify(form) !== JSON.stringify(saved)
  const dirtyCurrencies = JSON.stringify(currencies.map(({ code, mode, rounding }) => ({ code, mode, rounding }))) !== JSON.stringify(savedCurrencies.map(({ code, mode, rounding }) => ({ code, mode, rounding })))
  const languagesLeft = useMemo(
    () => loc.offeredLanguages.filter((c) => !languages.includes(c)).map((c) => ({ id: c, label: languageName(c) })).sort((a, b) => a.label.localeCompare(b.label, locale)),
    [loc.offeredLanguages, languages],
  )
  const dirtyLanguages = JSON.stringify(languages) !== JSON.stringify(savedLanguages)

  const write = async (card: 'info' | 'currencies' | 'languages', work: () => Promise<void>, toast: string, done: () => void, refused?: (error: unknown) => boolean) => {
    setBusy(card)
    setFailure(null)
    try {
      await work()
      done()
      onSaved(toast)
    } catch (error) {
      if (!refused?.(error)) setFailure({ card, text: refusalText(error) })
    } finally {
      setBusy(null)
    }
  }

  const saveInfo = () => {
    if (form.name.trim() === '') return setInfoProblem({ field: 'name', text: words.nameMissing })
    if (!/^\d{1,9}$/.test(form.nextOrderNumber.trim()) || Number(form.nextOrderNumber) < 1) return setInfoProblem({ field: 'next', text: words.nextMissing })
    setInfoProblem(null)
    // The tax id as the API stores it (taxIdOf), so the box shows what was saved.
    const sent = { ...form, orderPrefix: form.orderPrefix.toUpperCase(), taxId: form.taxId.trim().toUpperCase().replaceAll(' ', ''), nextOrderNumber: String(Number(form.nextOrderNumber)) }
    void write(
      'info',
      () => saveStoreInfo({ ...sent, nextOrderNumber: Number(sent.nextOrderNumber) }),
      words.savedInfo,
      () => {
        setSaved(sent)
        setForm(sent)
      },
      (error) => {
        if (!isApiError(error) || !taxRefusals.has(error.code)) return false
        setInfoProblem({ field: 'taxId', text: refusalText(error) })
        return true
      },
    )
  }

  useEffect(() => {
    if (infoProblem?.field !== 'taxId') return
    taxInput.current?.scrollIntoView({ block: 'center' })
    taxInput.current?.focus({ preventScroll: true })
  }, [infoProblem])

  const logo = (file: File | undefined) => {
    if (!file) return
    if (file.size > 5_000_000) return setLogoProblem(fill(words.logoTooBig, { size: (file.size / 1_000_000).toFixed(1) }))
    setLogoProblem(null)
    setBusy('logo')
    void uploadPhoto(file).then((r) => {
      setBusy(null)
      if (r.ok) setForm((f) => ({ ...f, logoAssetId: r.assetId }))
      else setLogoProblem(words.logoFailed)
    })
  }

  const field = (key: 'name' | 'legalName' | 'description' | 'contactEmail' | 'contactPhone' | 'taxId', label: string, help: string, wide = false, max = 200) => (
    <div className={wide ? 'df-set-field df-set-field--wide' : 'df-set-field'}>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      {help && <span className="df-set-help">{help}</span>}
      {key === 'contactPhone' ? (
        <PhoneInput id={`${id}-${key}`} value={form[key]} onValue={(contactPhone) => setForm({ ...form, contactPhone })} country={info.country ?? undefined} readOnly={ro} />
      ) : (
        <input
          id={`${id}-${key}`}
          value={form[key]}
          ref={key === 'taxId' ? taxInput : undefined}
          readOnly={ro}
          maxLength={max}
          aria-invalid={infoProblem?.field === key}
          aria-describedby={infoProblem?.field === key ? `${id}-${key}-problem` : undefined}
          onChange={(e) => setForm({ ...form, [key]: key === 'taxId' && gstin ? e.target.value.replace(/\s/g, '').slice(0, 15) : e.target.value })}
        />
      )}
      {infoProblem?.field === key && (
        <span id={`${id}-${key}-problem`} className="df-set-problem">
          {infoProblem.text}
        </span>
      )}
    </div>
  )
  const address = (key: 'street' | 'city' | 'postal' | 'region', label: string, help = '', wide = false) => (
    <div className={wide ? 'df-set-field df-set-field--wide' : 'df-set-field'}>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      {help && <span className="df-set-help">{help}</span>}
      <input id={`${id}-${key}`} value={form.address[key]} readOnly={ro} maxLength={200} onChange={(e) => setForm({ ...form, address: { ...form.address, [key]: e.target.value } })} />
    </div>
  )

  const from = loc.pricingCurrency ?? ''
  const choices = mainChoices(loc)
  const canChangeMain = canEdit && !loc.pricingCurrencyLocked && from !== '' && choices.length > 0
  const changeMain = (to: string) => {
    setChangingMain({ error: null })
    setBusy('currencies')
    changeMainCurrency(to).then(
      () => {
        setBusy(null)
        setChangingMain(null)
        onMainChanged(fill(words.changedMain, { code: to }))
      },
      (error: unknown) => {
        setBusy(null)
        setChangingMain({ error: refusalText(error) })
      },
    )
  }

  const sendCurrencies = () => write('currencies', () => saveCurrencies(currencies.map(({ code, mode, rounding }) => ({ code, mode, rounding }))), words.savedCurrencies, () => setSavedCurrencies(currencies))

  /** The API moves a removed currency's markets to the main one (CATALOG O9), so the merchant agrees to that first. */
  const saveCurrencyList = async () => {
    const removed = savedCurrencies.map((c) => c.code).filter((code) => !currencies.some((c) => c.code === code))
    if (removed.length === 0) return sendCurrencies()
    setBusy('currencies')
    setFailure(null)
    let markets: Market[]
    try {
      markets = await loadAllMarkets()
    } catch (error) {
      setFailure({ card: 'currencies', text: refusalText(error) })
      return
    } finally {
      setBusy(null)
    }
    const moving = removed.flatMap((code) => {
      const names = markets.filter((m) => m.currency === code).map((m) => m.name)
      return names.length > 0 ? [fill(words.switchBody, { code, main: from, markets: formatList(names) })] : []
    })
    if (moving.length === 0) return sendCurrencies()
    setSwitching(moving.join(' '))
  }

  const stopConverting = (c: Currency) =>
    setAsk({
      title: fill(words.stopTitle, { code: c.code }),
      target: c.code,
      consequence: fill(words.stopBody, { code: c.code }),
      notes: [words.stopNote],
      confirmLabel: words.stopConfirm,
      onConfirm: () => setCurrencies((list) => list.map((x) => (x.code === c.code ? { ...x, mode: 'manual' } : x))),
    })

  return (
    <div className="df-set-store">
      <section className="df-set-card" aria-labelledby={`${id}-info`}>
        <h2 id={`${id}-info`}>{words.title}</h2>
        {failure?.card === 'info' && (
          <p className="df-set-failure" role="alert">
            {failure.text}
          </p>
        )}
        <div className="df-set-grid df-set-grid--aligned">
          {field('name', words.name, words.nameHelp, false, 80)}
          {field('legalName', words.legal, words.legalHelp)}
          {field('description', words.description, fill(words.descriptionHelp, { count: String(form.description.length) }), true, 120)}
          {field('contactEmail', words.email, words.emailHelp, false, 320)}
          {field('contactPhone', words.phone, '', false, 40)}
          {address('street', words.street, words.streetHelp, true)}
          {address('city', words.city)}
          {address('postal', labels.postal)}
          {address('region', labels.region)}
          <div className="df-set-field">
            <label htmlFor={`${id}-country`}>{words.countryLabel}</label>
            <span className="df-set-help">{words.countryHelp}</span>
            <input id={`${id}-country`} value={info.country ? (new Intl.DisplayNames([locale], { type: 'region' }).of(info.country) ?? info.country) : ''} readOnly className="df-set-locked" />
          </div>
          {field('taxId', labels.taxId, labels.taxHelp, true, 30)}
        </div>
        <div className="df-set-grid df-set-grid--three df-set-grid--aligned">
          <div className="df-set-field">
            <label htmlFor={`${id}-tz`}>{words.timeZone}</label>
            <span className="df-set-help">{words.timeZoneHelp}</span>
            <select id={`${id}-tz`} value={form.timeZone} disabled={ro} onChange={(e) => setForm({ ...form, timeZone: e.target.value })}>
              {zoneOptions.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </select>
          </div>
          <div className="df-set-field">
            <label htmlFor={`${id}-units`}>{words.units}</label>
            <span className="df-set-help">{words.unitsHelp}</span>
            <select id={`${id}-units`} value={form.unitSystem} disabled={ro} onChange={(e) => setForm({ ...form, unitSystem: e.target.value === 'imperial' ? 'imperial' : 'metric' })}>
              <option value="metric">{words.metric}</option>
              <option value="imperial">{words.imperial}</option>
            </select>
          </div>
          <div className="df-set-field">
            <span className="df-set-label" id={`${id}-orders`}>
              {words.orders}
            </span>
            <span className="df-set-help">{fill(words.nextOrder, { number: `${form.orderPrefix.toUpperCase()}${form.nextOrderNumber}` })}</span>
            <span className="df-set-pair" role="group" aria-labelledby={`${id}-orders`}>
              <input aria-label={words.prefix} className="df-set-mono" value={form.orderPrefix} readOnly={ro} maxLength={6} onChange={(e) => setForm({ ...form, orderPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })} />
              <input
                aria-label={words.nextNumber}
                className="df-set-mono"
                inputMode="numeric"
                value={form.nextOrderNumber}
                readOnly={ro}
                maxLength={9}
                aria-invalid={infoProblem?.field === 'next'}
                aria-describedby={infoProblem?.field === 'next' ? `${id}-next-problem` : undefined}
                onChange={(e) => setForm({ ...form, nextOrderNumber: e.target.value.replace(/\D/g, '') })}
              />
            </span>
            {infoProblem?.field === 'next' && (
              <span id={`${id}-next-problem`} className="df-set-problem">
                {infoProblem.text}
              </span>
            )}
          </div>
        </div>
        <div className="df-set-logo">
          {form.logoAssetId ? (
            <AssetImage url={`/api/assets/${form.logoAssetId}`} alt={words.logoAlt} className="df-set-logo-image" placeholder="" />
          ) : (
            <span className="df-set-logo-initial" aria-hidden="true">
              {form.name.trim().slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className={logoProblem ? 'df-set-problem' : 'df-set-help'} role={logoProblem ? 'alert' : undefined}>
            {logoProblem ?? (form.logoAssetId !== saved.logoAssetId ? words.logoNew : words.logoHelp)}
          </span>
          {canEdit && (
            <label className="df-button df-button--small df-set-upload">
              {busy === 'logo' ? words.uploading : words.replace}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy !== null} onChange={(e) => logo(e.target.files?.[0])} />
            </label>
          )}
        </div>
        <div className="df-set-foot">
          <span className="df-set-help">{words.savesCard}</span>
          {canEdit && (
            <button type="button" className="df-button df-button--primary" disabled={busy !== null || !dirtyInfo} onClick={saveInfo}>
              {busy === 'info' ? words.saving : words.saveInfo}
            </button>
          )}
        </div>
      </section>

      <section className="df-set-card" aria-labelledby={`${id}-cur`}>
        <h2 id={`${id}-cur`}>{words.currencies}</h2>
        <p className="df-set-lede">{words.currenciesSub}</p>
        {failure?.card === 'currencies' && (
          <p className="df-set-failure" role="alert">
            {failure.text}
          </p>
        )}
        <div className="df-set-currency df-set-currency--main">
          <strong>{from}</strong>
          <span>{words.mainCurrency}</span>
          {canChangeMain && (
            <button type="button" className="df-set-link" aria-label={fill(words.changeMainNamed, { code: from })} disabled={busy !== null} onClick={() => setChangingMain({ error: null })}>
              {words.changeMain}
            </button>
          )}
        </div>
        {currencies.map((c) => {
          const shown = example(c.code, c.rounding, loc.examples)
          return (
            <div key={c.code} className="df-set-currency">
              <div className="df-set-currency-head">
                <strong>{c.code}</strong>
                {c.pausedByPlan && <span className="df-set-paused">{words.pausedByPlan}</span>}
                <span>{c.mode === 'convert' ? fill(words.converted, { code: loc.pricingCurrency ?? '' }) : words.typed}</span>
                {canEdit && (
                  <>
                    <button type="button" role="switch" aria-checked={c.mode === 'convert'} aria-label={fill(words.convertNamed, { code: c.code })} className="df-switch" onClick={() => (c.mode === 'convert' ? stopConverting(c) : setCurrencies((list) => list.map((x) => (x.code === c.code ? { ...x, mode: 'convert', rounding: 'ends-99' } : x))))}>
                      <span aria-hidden="true" />
                      {words.convert}
                    </button>
                    <button type="button" className="df-set-link" onClick={() => setCurrencies((list) => list.filter((x) => x.code !== c.code))}>
                      {fill(words.remove, { name: c.code })}
                    </button>
                  </>
                )}
              </div>
              {c.mode === 'convert' ? (
                <div className="df-set-currency-round">
                  <label htmlFor={`${id}-round-${c.code}`}>{words.round}</label>
                  <select id={`${id}-round-${c.code}`} value={c.rounding} disabled={ro} onChange={(e) => setCurrencies((list) => list.map((x) => (x.code === c.code ? { ...x, rounding: e.target.value === 'none' ? 'none' : e.target.value === 'nearest' ? 'nearest' : 'ends-99' } : x)))}>
                    <option value="none">{words.roundNone}</option>
                    <option value="nearest">{words.roundNearest}</option>
                    <option value="ends-99">{words.round99}</option>
                  </select>
                  <span>{shown ?? words.noRate}</span>
                </div>
              ) : (
                <p className="df-set-typed">{fill(words.typedNote, { code: c.code })}</p>
              )}
            </div>
          )
        })}
        {canEdit && (
          <div className="df-set-foot">
            <select
              aria-label={words.addCurrency}
              value=""
              onChange={(e) => {
                const code = e.target.value
                if (code) setCurrencies((list) => [...list, { code, mode: 'convert', rounding: 'ends-99', status: 'active', pausedByPlan: false }])
              }}
            >
              <option value="">{words.addCurrency}</option>
              {addableCurrencies(loc, currencies).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button ref={saveCurrenciesButton} type="button" className="df-button df-button--primary" disabled={busy !== null || !dirtyCurrencies} onClick={() => void saveCurrencyList()}>
              {busy === 'currencies' ? words.saving : words.saveCurrencies}
            </button>
          </div>
        )}
        <span className="df-set-help">{fill(words.mainFixed, { code: loc.pricingCurrency ?? '' })}</span>
      </section>

      <section className="df-set-card" aria-labelledby={`${id}-lang`}>
        <h2 id={`${id}-lang`}>{words.languages}</h2>
        <p className="df-set-lede">{words.languagesSub}</p>
        {failure?.card === 'languages' && (
          <p className="df-set-failure" role="alert">
            {failure.text}
          </p>
        )}
        <ul className="df-set-languages">
          {languages.map((code) => (
            <li key={code}>
              <strong>{languageName(code)}</strong>
              {pausedLanguages.has(code) && <span className="df-set-paused">{words.pausedByPlan}</span>}
              <span>{code === main ? words.mainLanguage : savedLanguages.includes(code) ? (progress[code] ?? words.progressLoading) : words.notYet}</span>
              {canEdit && code !== main && (
                <button
                  type="button"
                  className="df-set-link"
                  onClick={() =>
                    setAsk({ title: fill(words.removeLanguageTitle, { name: languageName(code) }), target: languageName(code), consequence: words.removeLanguageBody, confirmLabel: words.removeLanguage, onConfirm: () => setLanguages((l) => l.filter((x) => x !== code)) })
                  }
                >
                  {fill(words.remove, { name: languageName(code) })}
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="df-set-foot">
            <span id={`${id}-add-language`} className="df-visually-hidden">
              {words.addLanguage}
            </span>
            <SearchSelect
              options={languagesLeft}
              value={null}
              onChange={(code) => setLanguages((l) => [...l, code])}
              labelledBy={`${id}-add-language`}
              placeholder={languagesLeft.length === 0 ? words.noLanguagesLeft : words.addLanguage}
              noMatches={words.noMatchingLanguage}
              disabled={languagesLeft.length === 0}
            />
            <button type="button" className="df-button df-button--primary" disabled={busy !== null || !dirtyLanguages} onClick={() => void write('languages', () => saveLanguages(languages, main), words.savedLanguages, () => setSavedLanguages(languages))}>
              {busy === 'languages' ? words.saving : words.saveLanguages}
            </button>
          </div>
        )}
      </section>
      {changingMain && (
        <ConfirmDialog
          open
          title={words.changeMainTitle}
          target=""
          choices={[{ key: 'currency', label: words.changeMainPick, options: choices.map((c) => ({ value: c, label: c })), initial: choices[0] ?? '', error: () => null }]}
          consequence={(_, picks) => {
            const to = picks['currency'] ?? ''
            return fill(words.changeMainBody, { from, to, example: example(to, mainRounding(to, savedCurrencies), loc.examples) ?? words.noRate })
          }}
          confirmLabel={words.changeMainConfirm}
          cancelLabel={words.cancel}
          danger
          error={changingMain.error}
          onCancel={() => setChangingMain(null)}
          onConfirm={(_, __, picks) => changeMain(picks['currency'] ?? '')}
        />
      )}
      {switching !== null && (
        <ConfirmDialog
          open
          title={fill(words.switchTitle, { main: from })}
          target=""
          consequence={switching}
          confirmLabel={words.switchConfirm}
          cancelLabel={words.cancel}
          danger
          onCancel={() => {
            // The button was disabled while the markets loaded, so the dialog has no focus of its own to give back.
            flushSync(() => setSwitching(null))
            saveCurrenciesButton.current?.focus()
          }}
          onConfirm={() => {
            setSwitching(null)
            void sendCurrencies()
          }}
        />
      )}
      {ask && <ConfirmDialog key={`${ask.title}|${ask.target}`} {...ask} open cancelLabel={words.cancel} onCancel={() => setAsk(null)} onConfirm={(...args) => { setAsk(null); ask.onConfirm(...args) }} />}
    </div>
  )
}
