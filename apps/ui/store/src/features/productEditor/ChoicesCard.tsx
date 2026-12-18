import { ConfirmDialog, type ConfirmDialogProps } from '@dripfunnel/shared/ui'
import { formatMoney, minorOf } from '@dripfunnel/shared/format'
import { Fragment, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { fill, formatCount, locale, messages, plural } from '../../messages'
import type { StockLevel, Warehouse } from '../../api/stock'
import { AssetImage } from '../common/AssetImage'
import { combinationsOf, maxOptions, maxVersions, newVersionCount, quantityOf, syncVersions, versionKey, type Draft, type DraftOption, type DraftProblem, type DraftVersion } from '../common/productDraft'
import { Card, exampleOf, Money, PriceField, priceProblemOf, Profit, type PriceKey, type Update } from './EditorCards'
import { reservedLine, StockHistory, type StockHistoryView } from './StockCard'
import { VersionPhotoDialog, type VersionPhotoUpload } from './VersionPhotoDialog'

/** The versions' stock at the default location, for a physical product (null otherwise). */
export interface VersionStock {
  warehouse: Warehouse | null
  canStock: boolean
  levels: ReadonlyMap<string, readonly StockLevel[]>
  history: StockHistoryView
  onHistory: () => void
  names: ReadonlyMap<string, string>
}

const words = messages.editor

export type Ask = (props: Omit<ConfirmDialogProps, 'open' | 'onCancel' | 'cancelLabel'>) => void

const isColour = (name: string) => /colou?r/i.test(name)
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** One kind of choice with its values: renamed, moved up, its values added with Enter and removed with ×. */
const OptionRow = ({ draft, index, update, disabled, ask, onToast, focus = false }: { draft: Draft; index: number; update: Update; disabled: boolean; ask: Ask; onToast: (text: string) => void; focus?: boolean }) => {
  const id = useId()
  const [typed, setTyped] = useState('')
  const valueInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus) valueInput.current?.focus()
  }, [focus])
  const option = draft.options[index]
  if (!option) return null
  const made = draft.versions.some((v) => v.id !== null || v.choices.length === draft.options.length)
  const setOption = (change: (o: DraftOption) => DraftOption) => update((d) => ({ ...d, options: d.options.map((o, i) => (i === index ? change(o) : o)) }))
  const addValue = () => {
    const name = typed.trim()
    if (!name) return
    if (option.values.some((v) => sameName(v.name, name))) return onToast(fill(words.choices.duplicate, { name }))
    setTyped('')
    setOption((o) => ({ ...o, values: [...o.values, { id: null, name: name.slice(0, 100) }] }))
  }
  const removeValue = (name: string) => {
    const gone = draft.versions.filter((v) => v.choices[index] !== undefined && sameName(v.choices[index] ?? '', name))
    const drop = () => update((d) => ({ ...d, options: d.options.map((o, i) => (i === index ? { ...o, values: o.values.filter((v) => v.name !== name) } : o)), versions: d.versions.filter((v) => !gone.includes(v)) }))
    if (gone.length === 0 || !made) return drop()
    ask({ title: fill(words.choices.removeValueTitle, { name }), target: option.name, consequence: fill(words.choices.removeValueBody, { count: formatCount(gone.length) }), confirmLabel: fill(words.choices.removeKind, { name }), danger: true, onConfirm: drop })
  }
  const removeOption = () => {
    // Versions merge: each combination left keeps its first version, as CatEditor's removal does.
    const merge = () =>
      update((d) => {
        const options = d.options.filter((_, i) => i !== index)
        const seen = new Map<string, DraftVersion>()
        for (const v of d.versions) {
          const choices = v.choices.filter((_, i) => i !== index)
          const key = choices.join('\u0000').toLowerCase()
          if (!seen.has(key)) seen.set(key, { ...v, choices })
        }
        return { ...d, options, versions: [...seen.values()] }
      })
    if (!made) return merge()
    ask({ title: fill(words.choices.removeKindTitle, { name: option.name }), target: option.name, consequence: words.choices.removeKindBody, confirmLabel: fill(words.choices.removeKind, { name: option.name }), danger: true, onConfirm: merge })
  }
  const moveUp = () =>
    update((d) => {
      const swap = <T,>(list: readonly T[]): T[] => {
        const out = [...list]
        const [a, b] = [out[index - 1], out[index]]
        if (a === undefined || b === undefined) return out
        out[index - 1] = b
        out[index] = a
        return out
      }
      return { ...d, options: swap(d.options), versions: d.versions.map((v) => (v.choices.length === d.options.length ? { ...v, choices: swap(v.choices) } : v)) }
    })
  return (
    <div className="df-editor-option">
      <div className="df-editor-option-head">
        <input aria-label={words.choices.kindName} value={option.name} maxLength={60} readOnly={disabled} onChange={(event) => setOption((o) => ({ ...o, name: event.target.value }))} />
        {!disabled && index > 0 && (
          <button type="button" className="df-editor-link" aria-label={fill(words.choices.moveUp, { name: option.name })} onClick={moveUp}>
            ↑
          </button>
        )}
        {!disabled && (
          <button type="button" className="df-editor-link" aria-label={fill(words.choices.removeKind, { name: option.name })} onClick={removeOption}>
            {words.choices.remove}
          </button>
        )}
      </div>
      <div className="df-editor-values">
        {option.values.map((v) => (
          <span key={v.id ?? v.name} className="df-editor-value">
            {v.name}
            {!disabled && (
              <button type="button" aria-label={fill(words.choices.removeValue, { name: v.name })} onClick={() => removeValue(v.name)}>
                ×
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            ref={valueInput}
            id={id}
            className="df-editor-value-input"
            aria-label={`${option.name}: ${words.choices.valuePlaceholder}`}
            value={typed}
            placeholder={isColour(option.name) ? words.choices.colourPlaceholder : words.choices.valuePlaceholder}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ',') return
              event.preventDefault()
              addValue()
            }}
            onBlur={addValue}
          />
        )}
      </div>
    </div>
  )
}

/** A version's photo is one of the product's photos; a new one is uploaded into Photos as well (#1460). */
export interface VersionPhotos {
  upload: VersionPhotoUpload
}

type BulkValues = Record<PriceKey | 'stock', string>

const noBulk: BulkValues = { price: '', compareAt: '', cost: '', stock: '' }
const bulkKeys: PriceKey[] = ['price', 'compareAt', 'cost']

/** "Set values for all…": each value filled in goes on every version made; one left empty keeps each version's own. Stock only where the table has an editable Stock column. */
const BulkDialog = ({ count, currency, canStock, onApply, onCancel }: { count: number; currency: string; canStock: boolean; onApply: (values: BulkValues) => void; onCancel: () => void }) => {
  const id = useId()
  const [values, setValues] = useState(noBulk)
  const typed = (key: keyof BulkValues) => values[key].trim() !== ''
  const problemOf = (key: PriceKey) => {
    if (!typed(key)) return null
    const amount = minorOf(values[key], currency)
    if (key === 'price' && amount !== 'invalid' && amount !== null && amount <= 0) return words.price.missing
    return amount === 'invalid' ? fill(words.price.invalid, { example: exampleOf(currency) }) : null
  }
  const stockProblem = canStock && quantityOf(values.stock) === 'invalid' ? words.stock.invalid : null
  const anyTyped = bulkKeys.some(typed) || (canStock && typed('stock'))
  const blocked = !anyTyped ? words.versions.setNone : bulkKeys.some((k) => problemOf(k) !== null) || stockProblem !== null ? words.versions.setFix : null
  return (
    <ConfirmDialog
      open
      title={words.versions.setPriceTitle}
      target={fill(words.versions.title, { count: formatCount(count) })}
      consequence={words.versions.setBody}
      confirmLabel={messages.editor.apply}
      cancelLabel={messages.editor.cancel}
      blocked={blocked}
      onCancel={onCancel}
      onConfirm={() => onApply(canStock ? values : { ...values, stock: '' })}
    >
      <div className="df-editor-bulk">
        <p className="df-field-hint">{words.versions.setKeeps}</p>
        {bulkKeys.map((key) => (
          <PriceField key={key} id={`${id}-${key}`} field={key} value={values[key]} currency={currency} problem={problemOf(key)} readOnly={false} onChange={(value) => setValues((v) => ({ ...v, [key]: value }))} />
        ))}
        {canStock && (
          <div className="df-editor-field">
            <label htmlFor={`${id}-stock`}>{words.stock.title}</label>
            <input id={`${id}-stock`} inputMode="numeric" value={values.stock} placeholder={words.stock.countPlaceholder} aria-invalid={stockProblem !== null} aria-describedby={stockProblem ? `${id}-stock-p` : undefined} onChange={(event) => setValues((v) => ({ ...v, stock: event.target.value }))} />
            {stockProblem && (
              <span id={`${id}-stock-p`} className="df-editor-problem">
                {stockProblem}
              </span>
            )}
          </div>
        )}
      </div>
    </ConfirmDialog>
  )
}

/** The versions table: photo, price, code and whether each shows, with compare-at price and cost under "More"; "We don't make this" leaves a combination out. */
const VersionsTable = ({ draft, update, disabled, currency, problems, ask, stock, manual, photos }: { draft: Draft; update: Update; disabled: boolean; currency: string; problems: readonly DraftProblem[]; ask: Ask; stock: VersionStock | null; manual: readonly string[]; photos: VersionPhotos }) => {
  const where = stock?.warehouse ?? null
  const typedAt = (v: DraftVersion) => (where ? (draft.stock[versionKey(v.choices)]?.[where.id] ?? '') : '')
  const setStockOf = (v: DraftVersion, text: string) => where && update((d) => ({ ...d, stock: { ...d.stock, [versionKey(v.choices)]: { ...d.stock[versionKey(v.choices)], [where.id]: text } } }))
  const id = useId()
  const [search, setSearch] = useState('')
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [bulk, setBulk] = useState(false)
  const [choosing, setChoosing] = useState<number | null>(null)
  const live = draft.versions.filter((v) => !v.removed)
  const q = search.trim().toLowerCase()
  const shown = draft.versions.map((v, i) => ({ v, i })).filter(({ v }) => !q || v.choices.join(' ').toLowerCase().includes(q))
  const set = (index: number, patch: Partial<DraftVersion>) => update((d) => ({ ...d, versions: d.versions.map((v, i) => (i === index ? { ...v, ...patch } : v)) }))
  const toggle = (index: number, v: DraftVersion) => {
    const name = v.choices.join(' / ')
    if (v.removed) return set(index, { removed: false })
    if (!v.visible) return set(index, { visible: true })
    const others = draft.versions.filter((x, j) => j !== index && !x.removed && x.visible).length
    if (others === 0) return ask({ title: name, target: name, consequence: words.versions.allHidden, confirmLabel: messages.editor.apply, onConfirm: () => update((d) => ({ ...d, visible: false })) })
    ask({
      title: fill(words.versions.stopTitle, { name }),
      target: '',
      consequence: words.versions.stopLine,
      confirmLabel: words.versions.hideConfirm,
      choices: [
        {
          key: 'how',
          label: name,
          options: [
            { value: 'hide', label: words.versions.hideIt, hint: words.versions.hideItSub, confirmLabel: words.versions.hideConfirm },
            { value: 'remove', label: words.versions.notMake, hint: fill(words.versions.notMakeSub, { name }), confirmLabel: words.versions.notMakeConfirm },
          ],
          initial: 'hide',
          error: () => null,
        },
      ],
      onConfirm: (_, __, picks) => set(index, picks['how'] === 'remove' ? { removed: true } : { visible: false }),
    })
  }
  const setAll = (values: BulkValues) => {
    setBulk(false)
    const filled: Partial<Record<PriceKey, string>> = {}
    for (const key of bulkKeys) if (values[key].trim() !== '') filled[key] = values[key].trim()
    const count = values.stock.trim()
    update((d) => {
      const counted = { ...d.stock }
      if (where && count !== '') for (const v of d.versions.filter((x) => !x.removed)) counted[versionKey(v.choices)] = { ...d.stock[versionKey(v.choices)], [where.id]: count }
      return { ...d, versions: d.versions.map((v) => (v.removed ? v : { ...v, ...filled })), stock: counted }
    })
  }
  const photoOf = (v: DraftVersion) => draft.photos.find((p) => p.assetId === v.photoAssetId) ?? null
  const usedBy = (assetId: string) => live.filter((v) => v.photoAssetId === assetId).length
  const choose = choosing === null ? null : (draft.versions[choosing] ?? null)
  const toggleMore = (key: string) => setOpened((s) => (s.has(key) ? new Set([...s].filter((k) => k !== key)) : new Set([...s, key])))
  const columns = 6 + manual.length + (where ? 1 : 0)
  return (
    <div className="df-editor-versions">
      <div className="df-editor-versions-head">
        <h3>{fill(words.versions.title, { count: formatCount(live.length) })}</h3>
        {!disabled && (
          <button type="button" className="df-editor-link" onClick={() => setBulk(true)}>
            {words.versions.setPrice}
          </button>
        )}
      </div>
      {bulk && <BulkDialog count={live.length} currency={currency} canStock={where !== null && stock?.canStock === true} onApply={setAll} onCancel={() => setBulk(false)} />}
      {choose && choosing !== null && (
        <VersionPhotoDialog
          name={choose.choices.join(' / ')}
          photos={draft.photos}
          usedBy={usedBy}
          current={photoOf(choose)?.assetId ?? null}
          upload={photos.upload}
          onUse={(assetId) => {
            set(choosing, { photoAssetId: assetId })
            setChoosing(null)
          }}
          onMain={() => {
            set(choosing, { photoAssetId: null })
            setChoosing(null)
          }}
          onCancel={() => setChoosing(null)}
        />
      )}
      {stock && where && (
        <div className="df-editor-stock-summary">
          <span>{fill(messages.editor.stock.versionsTotal, { count: formatCount(live.reduce((sum, v) => sum + (Number(typedAt(v)) || 0), 0)) })}</span>
          {(() => {
            const all = draft.versions.flatMap((v) => (v.id && !v.removed ? (stock.levels.get(v.id) ?? []) : []))
            return reservedLine(all, all.reduce((sum, l) => sum + l.onHand, 0))
          })()}
          {draft.versions.some((v) => v.id) && <StockHistory history={stock.history} onToggle={stock.onHistory} names={stock.names} />}
        </div>
      )}
      {stock && !where && <p className="df-editor-hint">{messages.editor.stock.noWarehouse}</p>}
      {draft.versions.length > 8 && <input className="df-editor-versions-search" type="search" aria-label={words.versions.search} placeholder={words.versions.search} value={search} onChange={(event) => setSearch(event.target.value)} />}
      <div className="df-table-scroll">
        <table className="df-table df-editor-versions-table">
          <thead>
            <tr>
              <th>{words.versions.photo}</th>
              <th>{words.versions.version}</th>
              <th>{words.versions.price}</th>
              {manual.map((c) => (
                <th key={c}>{c}</th>
              ))}
              {where && <th>{messages.editor.stock.title}</th>}
              <th>{words.versions.code}</th>
              <th>{words.versions.onStore}</th>
              <th>
                <span className="df-visually-hidden">{words.versions.more}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ v, i }) => {
              const name = v.choices.join(' / ')
              const key = versionKey(v.choices)
              const bad = !v.removed && problems.includes('price') && !(typeof minorOf(v.price, currency) === 'number' && (minorOf(v.price, currency) as number) > 0)
              const compareProblem = v.removed ? null : priceProblemOf(v, 'compareAt', currency, problems)
              const costProblem = v.removed ? null : priceProblemOf(v, 'cost', currency, problems)
              const open = opened.has(key) || compareProblem !== null || costProblem !== null
              const photo = photoOf(v)
              const photoLabel = fill(photo ? words.versions.photoChange : words.versions.photoAdd, { name })
              return (
                <Fragment key={name || i}>
                  <tr className={v.removed ? 'df-editor-version--removed' : undefined}>
                    <td>
                      <button type="button" className={photo ? 'df-editor-vphoto' : 'df-editor-vphoto df-editor-vphoto--empty'} aria-label={photoLabel} title={photoLabel} disabled={disabled || v.removed} onClick={() => setChoosing(i)}>
                        {photo ? <AssetImage className="df-editor-photo-img" url={photo.url} alt="" placeholder="" /> : '+'}
                      </button>
                    </td>
                    <td>{name}</td>
                    <td>
                      <Money currency={currency}>
                        <input className="df-editor-cell" inputMode="decimal" aria-label={fill(words.versions.priceOf, { name })} value={v.price} readOnly={disabled || v.removed} aria-invalid={bad} onChange={(event) => set(i, { price: event.target.value })} />
                      </Money>
                    </td>
                    {manual.map((c) => (
                      <td key={c}>
                        <Money currency={c}>
                          <input className="df-editor-cell" inputMode="decimal" aria-label={fill(words.versions.manualOf, { currency: c, name })} value={v.manualPrices[c] ?? ''} readOnly={disabled || v.removed} onChange={(event) => set(i, { manualPrices: { ...v.manualPrices, [c]: event.target.value } })} />
                        </Money>
                      </td>
                    ))}
                    {where && (
                      <td>
                        <input className="df-editor-cell df-editor-cell--narrow" inputMode="numeric" aria-label={fill(messages.editor.stock.stockOf, { name })} value={typedAt(v)} placeholder={messages.editor.stock.countPlaceholder} readOnly={!stock?.canStock || v.removed} aria-invalid={problems.includes('stock') && quantityOf(typedAt(v)) === 'invalid'} onChange={(event) => setStockOf(v, event.target.value)} />
                      </td>
                    )}
                    <td>
                      <input className="df-editor-cell" aria-label={fill(words.versions.codeOf, { name })} value={v.sku} maxLength={64} readOnly={disabled || v.removed} onChange={(event) => set(i, { sku: event.target.value })} />
                    </td>
                    <td>
                      <button type="button" className={`df-editor-vis df-editor-vis--${v.removed ? 'removed' : v.visible ? 'visible' : 'hidden'}`} disabled={disabled} aria-label={v.removed || !v.visible ? fill(words.versions.show, { name }) : fill(words.versions.hide, { name })} onClick={() => toggle(i, v)}>
                        {v.removed ? words.versions.notMade : v.visible ? words.versions.visible : words.versions.hidden}
                      </button>
                    </td>
                    <td>
                      <button type="button" className="df-editor-link" aria-label={fill(words.versions.moreOf, { name })} aria-expanded={open} aria-controls={open ? `${id}-${i}` : undefined} onClick={() => toggleMore(key)}>
                        {words.versions.more}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="df-editor-version-more">
                      <td colSpan={columns}>
                        <div id={`${id}-${i}`} role="group" aria-label={fill(words.versions.moreOf, { name })} className="df-editor-version-prices">
                          <PriceField id={`${id}-${i}-compare`} field="compareAt" value={v.compareAt} currency={currency} problem={compareProblem} readOnly={disabled || v.removed} onChange={(value) => set(i, { compareAt: value })} />
                          <PriceField id={`${id}-${i}-cost`} field="cost" value={v.cost} currency={currency} problem={costProblem} readOnly={disabled || v.removed} onChange={(value) => set(i, { cost: value })} />
                          <Profit version={v} currency={currency} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="df-editor-hint">{words.versions.help}</p>
    </div>
  )
}

/** The suggested kinds not taken yet and Custom…, for both "Pick a kind:" and "Add another:" (CATALOG-DESIGN D1–D2). */
const KindChips = ({ label, taken, shown, onPick, ask, firstChip, children }: { label: string; taken: readonly DraftOption[]; shown: number; onPick: (name: string) => void; ask: Ask; firstChip?: Ref<HTMLButtonElement>; children?: ReactNode }) => {
  const id = useId()
  const names = words.choices.suggest.filter((s) => !taken.some((o) => sameName(o.name, s))).slice(0, shown)
  return (
    <div className="df-editor-suggest" role="group" aria-labelledby={id}>
      <span id={id}>{label}</span>
      {names.map((s, i) => (
        <button key={s} ref={i === 0 ? firstChip : undefined} type="button" className="df-editor-chip" onClick={() => onPick(s)}>
          + {s}
        </button>
      ))}
      <button
        type="button"
        className="df-editor-chip"
        onClick={() =>
          ask({
            title: words.choices.customTitle,
            target: words.choices.customTitle,
            consequence: words.choices.askSub,
            confirmLabel: messages.editor.apply,
            input: { label: words.choices.customLabel, type: 'text', initial: '', error: (value) => (value.trim() === '' ? words.choices.customTitle : taken.some((o) => sameName(o.name, value)) ? fill(words.choices.duplicate, { name: value.trim() }) : null) },
            onConfirm: (_, value) => onPick(value ?? ''),
          })
        }
      >
        {words.choices.custom}
      </button>
      {children}
    </div>
  )
}

/** "Does it come in different sizes, colours or other choices?": up to three kinds, then their versions. */
export const ChoicesCard = ({ draft, update, disabled, currency, problems, ask, onToast, stock, photos, manual = [] }: { draft: Draft; update: Update; disabled: boolean; currency: string; problems: readonly DraftProblem[]; ask: Ask; onToast: (text: string) => void; stock: VersionStock | null; photos: VersionPhotos; manual?: readonly string[] }) => {
  // Picking the first kind is local state, so opening or cancelling it leaves the draft unchanged (#2084).
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState(false)
  const toggled = useRef(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const firstChip = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (toggled.current) (picking ? firstChip : addButton).current?.focus()
  }, [picking])
  const pick = (open: boolean) => {
    toggled.current = true
    setPicked(false)
    setPicking(open)
  }
  const addOption = (name: string) => {
    setPicking(false)
    update((d) => ({ ...d, options: [...d.options, { id: null, name: name.trim().slice(0, 60), values: [] }] }))
  }
  if (draft.options.length === 0)
    return (
      <Card>
        <div className="df-editor-ask">
          <div>
            <h2>{words.choices.ask}</h2>
            <p className="df-editor-hint">{words.choices.askSub}</p>
          </div>
          {!disabled && !picking && (
            <button ref={addButton} type="button" className="df-button" onClick={() => pick(true)}>
              {words.choices.add}
            </button>
          )}
        </div>
        {!disabled && picking && (
          <KindChips label={words.choices.pickKind} taken={draft.options} shown={6} onPick={(name) => { setPicked(true); addOption(name) }} ask={ask} firstChip={firstChip}>
            <button type="button" className="df-editor-link" onClick={() => pick(false)}>
              {words.cancel}
            </button>
          </KindChips>
        )}
      </Card>
    )
  const combos = combinationsOf(draft.options).length
  const fresh = newVersionCount(draft)
  const made = draft.versions.some((v) => v.choices.length === draft.options.length && draft.options.length > 0)
  const parts = draft.options.filter((o) => o.values.length > 0).map((o) => fill(words.choices.makesPart, { name: o.name, count: formatCount(o.values.length) })).join(' × ')
  const create = () => update((d) => ({ ...d, versions: syncVersions(d) }))
  // The first versions start at the first price and at stock 0, so the stock typed now is lost (#1450).
  const generate = () => {
    if (draft.versions.some((v) => v.choices.length > 0)) return create()
    const price = minorOf(draft.versions.find((v) => !v.removed)?.price ?? '', currency)
    const typed = stock?.canStock && stock.warehouse ? quantityOf(draft.stock[versionKey([])]?.[stock.warehouse.id] ?? '') : null
    const body = typeof price === 'number' && price > 0 ? fill(words.choices.createBody, { price: formatMoney({ amount: price, currency }, locale) }) : words.choices.createBodyUnpriced
    ask({
      title: fill(plural(words.choices.createTitle, combos), { count: formatCount(combos) }),
      target: '',
      consequence: typeof typed === 'number' && typed > 0 ? `${body} ${fill(words.choices.createStockLost, { count: formatCount(typed) })}` : body,
      confirmLabel: words.choices.createConfirm,
      onConfirm: create,
    })
  }
  return (
    <Card title={words.choices.title} aside={<span className="df-editor-meter">{words.choices.limits}</span>}>
      {draft.options.map((o, i) => (
        <OptionRow key={o.id ?? `new-${i}`} draft={draft} index={i} update={update} disabled={disabled} ask={ask} onToast={onToast} focus={picked && i === 0} />
      ))}
      {!disabled && draft.options.length < maxOptions && <KindChips label={words.choices.addAnother} taken={draft.options} shown={5} onPick={addOption} ask={ask} />}
      {combos > maxVersions ? (
        <p className="df-editor-generate df-editor-generate--bad" role="alert">
          {fill(words.choices.tooMany, { count: formatCount(combos) })}
        </p>
      ) : (
        parts !== '' && (
          <div className={fresh > 0 ? 'df-editor-generate df-editor-generate--ok' : 'df-editor-generate'}>
            <span>{!made ? <><strong>{fill(plural(words.choices.makesCount, combos), { count: formatCount(combos) })}</strong> {fill(words.choices.makesFrom, { parts })}</> : fresh > 0 ? fill(plural(words.choices.newOnes, fresh), { count: formatCount(fresh) }) : words.choices.upToDate}</span>
            {!disabled && fresh > 0 && (
              <button type="button" className="df-button df-button--primary" onClick={generate}>
                {made ? words.choices.update : fill(combos === 1 ? words.choices.createOne : words.choices.create, { count: formatCount(combos) })}
              </button>
            )}
          </div>
        )
      )}
      {made && <VersionsTable draft={draft} update={update} disabled={disabled} currency={currency} problems={problems} ask={ask} stock={stock} manual={manual} photos={photos} />}
    </Card>
  )
}
