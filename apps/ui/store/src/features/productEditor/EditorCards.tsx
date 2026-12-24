import { formatMoney, minorOf } from '@dripfunnel/shared/format'
import { RichTextField, type ConfirmDialogProps } from '@dripfunnel/shared/ui'
import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type ReactNode } from 'react'
import { fill, formatCount, locale, messages, plural } from '../../messages'
import { AssetImage } from '../common/AssetImage'
import { AssetVideo } from '../common/AssetVideo'
import { isVideoFile } from '../common/videoLength'
import { productKinds, type Draft, type DraftProblem, type DraftVersion, type ProductKind } from '../common/productDraft'

const words = messages.editor

export type Update = (change: (draft: Draft) => Draft) => void

export const Card = ({ title, aside, children }: { title?: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="df-editor-card">
    {(title || aside) && (
      <div className="df-editor-card-head">
        {title && <h2>{title}</h2>}
        {aside}
      </div>
    )}
    {children}
  </section>
)

/** "What are you selling?": the four kinds (FIRST-RELEASE §1); a supplier's are physical only (ACCESS §7.1), and a saved physical item stays one (#1459). */
export const KindCard = ({ draft, disabled, supplier, locked, onPick }: { draft: Draft; disabled: boolean; supplier: boolean; locked: boolean; onPick: (kind: ProductKind) => void }) => (
  <Card title={words.kind.title}>
    <div className="df-editor-kinds" role="radiogroup" aria-label={words.kind.title}>
      {productKinds.map((kind) => (
        <button key={kind} type="button" role="radio" aria-checked={draft.kind === kind} className="df-editor-kind" disabled={disabled || ((supplier || locked) && kind !== 'physical')} onClick={() => onPick(kind)}>
          <strong>{words.kind[kind]}</strong>
          <span>{words.kind[`${kind}Sub`]}</span>
        </button>
      ))}
    </div>
    {supplier && <p className="df-editor-hint">{words.kind.merchantOnly}</p>}
    {locked && <p className="df-editor-hint">{words.kind.locked}</p>}
  </Card>
)

export interface PendingPhoto {
  id: string
  name: string
  state: 'uploading' | 'failed'
  message: string | null
  /** A product's video shares the grid with its photos but not their limit; absent is a photo. */
  kind?: 'video'
}

export const maxPhotos = 20

/** Why no more photos fit: the plan's photos per product when it is below DripFunnel's own maximum (CATALOG P6, #1961). */
export const photosFullText = (limit: number, supplier: boolean): string =>
  limit >= maxPhotos ? words.photos.limit : fill(plural(supplier ? words.photos.storeFull : words.photos.planFull, limit), { count: formatCount(limit) })

/** The store's photos per product, and who is told about the plan behind it: a supplier never is (P11). */
export interface PhotoRoom {
  limit: number
  supplier: boolean
  canUpgrade: boolean
}

/** Photos that count toward the limit: those uploaded and those still uploading. A failed one doesn't (#1348). */
export const photosTaken = (photos: number, pending: readonly PendingPhoto[]): number => photos + pending.filter((p) => p.kind !== 'video' && p.state === 'uploading').length

/** Photos: the main one first, made main with a tap; uploads show while they run, and a failed one says why. A product's one video sits in the grid after them (#1401). */
export const PhotosCard = ({
  draft,
  update,
  disabled,
  pending,
  onFiles,
  videoOn,
  onVideo,
  onRetry,
  onDismiss,
  ask,
  room,
}: {
  draft: Draft
  room: PhotoRoom
  update: Update
  disabled: boolean
  ask: (props: Omit<ConfirmDialogProps, 'open' | 'onCancel' | 'cancelLabel'>) => void
  pending: readonly PendingPhoto[]
  onFiles: (files: File[]) => void
  /** The store's plan has video and it is switched on: the picker takes one MP4 or WebM, handed to `onVideo`. */
  videoOn: boolean
  onVideo: (file: File) => void
  onRetry: (id: string) => void
  onDismiss: (id: string) => void
}) => {
  const input = useRef<HTMLInputElement>(null)
  const altId = useId()
  const problemId = useId()
  const own = draft.photos
  const count = draft.photos.length
  const taken = photosTaken(count, pending)
  const { limit } = room
  const [leftOut, setLeftOut] = useState(0)
  const fullId = useId()
  const over = count > limit
  const full = count >= limit
  const noRoom = taken >= limit
  const planned = limit < maxPhotos
  // Warned at about 80% of the plan's limit (CATALOG P6); DripFunnel's own maximum has no plan to change.
  const near = planned && !noRoom && taken >= limit * 0.8
  const videoShown = videoOn
  // Disabled only once the photos are in, so the reason below always shows with it; a pick while uploads run adds what fits.
  const canAdd = !full || (videoOn && draft.video === null)
  // A supplier is told the store's limit, never the plan behind it (P11).
  const overWords = room.supplier ? { meter: words.photos.meterOverStore, video: words.photos.meterVideoOverStore } : { meter: words.photos.meterOver, video: words.photos.meterVideoOver }
  const meter = fill(videoShown ? (over ? overWords.video : words.photos.meterVideo) : over ? overWords.meter : words.photos.meter, { count: String(count), limit: String(limit), videos: draft.video ? '1' : '0' })
  const move = (assetId: string) => update((d) => ({ ...d, photos: [...d.photos.filter((p) => p.assetId === assetId), ...d.photos.filter((p) => p.assetId !== assetId)] }))
  const drop = (assetId: string) => update((d) => ({ ...d, photos: d.photos.filter((p) => p.assetId !== assetId), versions: d.versions.map((v) => (v.photoAssetId === assetId ? { ...v, photoAssetId: null } : v)) }))
  const remove = (assetId: string, name: string) => {
    const using = draft.versions.filter((v) => !v.removed && v.photoAssetId === assetId).length
    if (using === 0) return drop(assetId)
    ask({ title: fill(words.photos.remove, { name }), target: name, consequence: fill(plural(words.photos.removeUsed, using), { count: formatCount(using) }), confirmLabel: words.photos.dismiss, danger: true, onConfirm: () => drop(assetId) })
  }
  return (
    <Card title={words.photos.title} aside={<span className={near || over ? 'df-editor-meter df-editor-meter--warn' : 'df-editor-meter'}>{meter}</span>}>
      <ul className="df-editor-photos">
        {own.map((photo, i) => (
          <li key={photo.assetId} className={i === 0 ? 'df-editor-photo df-editor-photo--main' : 'df-editor-photo'}>
            <AssetImage className="df-editor-photo-img" url={photo.url} alt={photo.alt} placeholder="" />
            {i === 0 && <span className="df-editor-photo-main">{words.photos.main}</span>}
            {!disabled && (
              <span className="df-editor-photo-actions">
                {i > 0 && (
                  <button type="button" aria-label={words.photos.makeMain} title={words.photos.makeMain} onClick={() => move(photo.assetId)}>
                    ★
                  </button>
                )}
                <button type="button" aria-label={fill(words.photos.remove, { name: photo.alt || String(i + 1) })} title={fill(words.photos.remove, { name: photo.alt || String(i + 1) })} onClick={() => remove(photo.assetId, photo.alt || String(i + 1))}>
                  ×
                </button>
              </span>
            )}
          </li>
        ))}
        {videoShown && draft.video && (
          <li className="df-editor-photo df-editor-photo--video">
            {draft.video.uploaded ? (
              <AssetVideo className="df-editor-photo-img" url={draft.video.url} label={words.photos.video} placeholder="" />
            ) : (
              <span className="df-editor-photo-img df-editor-photo-img--none">{fill(words.photos.linkVideo, { url: draft.video.url })}</span>
            )}
            <span className="df-editor-photo-play" aria-hidden="true">
              ▶
            </span>
            {!disabled && (
              <span className="df-editor-photo-actions">
                <button type="button" aria-label={words.photos.removeVideo} title={words.photos.removeVideo} onClick={() => update((d) => ({ ...d, video: null }))}>
                  ×
                </button>
              </span>
            )}
          </li>
        )}
        {pending.map((p) => (
          <li
            key={p.id}
            className="df-editor-photo df-editor-photo--pending"
            role="status"
            aria-describedby={p.state !== 'uploading' && p.message ? `${problemId}-${p.id}` : undefined}
          >
            {p.state === 'uploading' ? (
              <span>{words.photos.uploading}</span>
            ) : (
              <span className="df-editor-photo-failed">
                <strong>{words.photos.failed}</strong>
                <span className="df-editor-photo-failed-actions">
                  <button type="button" onClick={() => onRetry(p.id)}>
                    {words.photos.retry}
                  </button>
                  <button type="button" onClick={() => onDismiss(p.id)}>
                    {words.photos.dismiss}
                  </button>
                </span>
              </span>
            )}
          </li>
        ))}
        {!disabled && (
          <li>
            <button type="button" className="df-editor-photo-add" disabled={!canAdd} aria-describedby={full ? fullId : undefined} onClick={() => input.current?.click()}>
              <span aria-hidden="true">+</span>
              {count === 0 && pending.length === 0 ? words.photos.add : words.photos.addMore}
            </button>
            <input
              ref={input}
              className="df-visually-hidden"
              type="file"
              accept={videoOn ? 'image/jpeg,image/png,image/webp,image/avif,image/heic,video/mp4,video/webm' : 'image/jpeg,image/png,image/webp,image/avif,image/heic'}
              multiple
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])]
                const videos = videoOn ? chosen.filter(isVideoFile) : []
                const photos = chosen.filter((f) => !videos.includes(f))
                const fits = Math.max(0, limit - taken)
                setLeftOut(Math.max(0, photos.length - fits))
                onFiles(photos.slice(0, fits))
                for (const file of videos) onVideo(file)
                event.target.value = ''
              }}
            />
          </li>
        )}
      </ul>
      {pending.map(
        (p) =>
          p.state !== 'uploading' &&
          p.message && (
            <p key={p.id} id={`${problemId}-${p.id}`} className="df-editor-photo-problem" role="status">
              {p.message}
            </p>
          ),
      )}
      {leftOut > 0 && (
        <p className="df-editor-hint" role="status">
          {fill(plural(words.photos.leftOut, leftOut), { count: formatCount(leftOut) })}
        </p>
      )}
      {near && <p className="df-editor-hint df-editor-hint--warn">{fill(plural(room.supplier ? words.photos.leftStore : words.photos.left, limit - taken), { count: formatCount(limit - taken) })}</p>}
      {full && (
        <p id={fullId} className="df-editor-hint">
          {photosFullText(limit, room.supplier)}
          {planned && room.canUpgrade && (
            <>
              {' '}
              <Link to="/billing">{words.photos.billing}</Link>
            </>
          )}
        </p>
      )}
      {videoOn && <p className="df-editor-hint">{words.photos.videoHint}</p>}
      {own[0] && (
        <div className="df-editor-field">
          <label htmlFor={altId}>
            {words.photos.altLabel} <span className="df-editor-hint-inline">{words.photos.altHint}</span>
          </label>
          <input id={altId} value={own[0].alt} maxLength={200} readOnly={disabled} onChange={(event) => update((d) => ({ ...d, photos: d.photos.map((p) => (p.assetId === own[0]?.assetId ? { ...p, alt: event.target.value } : p)) }))} />
        </div>
      )}
      <p className="df-editor-hint">{own.length > 0 ? words.photos.help : words.photos.helpNone}</p>
    </Card>
  )
}

const Problem = ({ id, text }: { id: string; text: string }) => (
  <span id={id} className="df-editor-problem">
    {text}
  </span>
)

/** The product's name and description. */
export const BasicsCard = ({ draft, update, disabled, problems }: { draft: Draft; update: Update; disabled: boolean; problems: readonly DraftProblem[] }) => {
  const nameId = useId()
  const descId = useId()
  const missing = problems.includes('name')
  return (
    <Card>
      <div className="df-editor-field">
        <label htmlFor={nameId}>{words.name.label}</label>
        <input id={nameId} value={draft.name} maxLength={255} readOnly={disabled} placeholder={words.name.placeholder} aria-invalid={missing} aria-describedby={missing ? `${nameId}-p` : undefined} onChange={(event) => update((d) => ({ ...d, name: event.target.value }))} />
        {missing && <Problem id={`${nameId}-p`} text={words.name.missing} />}
      </div>
      <div className="df-editor-field">
        <span id={descId} className="df-editor-label">
          {words.description.label} <span className="df-editor-hint-inline">{words.description.optional}</span>
        </span>
        <RichTextField value={draft.description} readOnly={disabled} labelledBy={descId} placeholder={words.description.placeholder} words={words.description} onChange={(html) => update((d) => ({ ...d, description: html }))} />
      </div>
    </Card>
  )
}

/** "1299.00" for a hint, in the currency's own decimals. */
export const exampleOf = (currency: string) => formatMoney({ amount: 129900, currency }, locale)

export type PriceKey = 'price' | 'compareAt' | 'cost'

/** Why a version's price, compare-at price or cost won't save, once a save was tried (`problems`); null when it will. */
export const priceProblemOf = (version: DraftVersion, key: PriceKey, currency: string, problems: readonly DraftProblem[]): string | null => {
  const price = minorOf(version.price, currency)
  const invalid = fill(words.price.invalid, { example: exampleOf(currency) })
  if (key === 'price') return problems.includes('price') && !(typeof price === 'number' && price > 0) ? (price === 'invalid' ? invalid : words.price.missing) : null
  if (key === 'compareAt') {
    const at = minorOf(version.compareAt, currency)
    return problems.includes('compare') && (at === 'invalid' || (typeof at === 'number' && typeof price === 'number' && at <= price)) ? words.price.compareLow : null
  }
  return problems.includes('cost') && minorOf(version.cost, currency) === 'invalid' ? invalid : null
}

const priceLabels: Record<PriceKey, { label: ReactNode; placeholder: string }> = {
  price: { label: words.price.price, placeholder: '0.00' },
  compareAt: { label: words.price.compare, placeholder: words.price.compareHint },
  cost: { label: <>{words.price.cost} <span className="df-editor-hint-inline">{words.price.costHint}</span></>, placeholder: words.price.costPlaceholder },
}

/** A money box with its currency written outside it, on its left: decoration, the box keeps its own name. The Price field and the versions table share it (#1349). */
export const Money = ({ currency, children }: { currency: string; children: ReactNode }) => (
  <span className="df-editor-money">
    <span aria-hidden="true">{currency}</span>
    {children}
  </span>
)

/** One money field of the Price card, also a version's and the bulk box's. */
export const PriceField = ({ id, field, value, currency, problem, readOnly, onChange }: { id: string; field: PriceKey; value: string; currency: string; problem: string | null; readOnly: boolean; onChange: (value: string) => void }) => (
  <div className="df-editor-field">
    <label htmlFor={id}>{priceLabels[field].label}</label>
    <Money currency={currency}>
      <input id={id} inputMode="decimal" value={value} readOnly={readOnly} placeholder={priceLabels[field].placeholder} aria-invalid={problem !== null} aria-describedby={problem ? `${id}-p` : undefined} onChange={(event) => onChange(event.target.value)} />
    </Money>
    {problem && <Problem id={`${id}-p`} text={problem} />}
  </div>
)

/** What each sale makes or loses, once a price and a cost are both typed. */
export const Profit = ({ version, currency }: { version: DraftVersion; currency: string }) => {
  const price = minorOf(version.price, currency)
  const cost = minorOf(version.cost, currency)
  if (!(typeof price === 'number' && price > 0 && typeof cost === 'number' && cost > 0)) return null
  const profit = price - cost
  const money = (amount: number) => formatMoney({ amount, currency }, locale)
  return <span className={profit >= 0 ? 'df-editor-profit' : 'df-editor-profit df-editor-profit--loss'}>{profit >= 0 ? fill(words.price.profit, { amount: money(profit), margin: String(Math.round((profit / price) * 100)) }) : fill(words.price.loss, { amount: money(-profit) })}</span>
}

/** Price, compare-at price and cost for a product without choices, with what the shopper pays and what it makes. */
export const PriceCard = ({ draft, update, disabled, currency, problems, inclusive, children }: { draft: Draft; update: Update; disabled: boolean; currency: string; problems: readonly DraftProblem[]; inclusive: boolean | null; children?: ReactNode }) => {
  const id = useId()
  const version = draft.versions[0]
  if (!version) return null
  const set = (patch: Partial<typeof version>) => update((d) => ({ ...d, versions: d.versions.map((v, i) => (i === 0 ? { ...v, ...patch } : v)) }))
  const price = minorOf(version.price, currency)
  const money = (amount: number) => formatMoney({ amount, currency }, locale)
  const shown = typeof price === 'number' && price > 0 ? price : null
  const breakdown = shown === null ? words.price.none : inclusive === false ? fill(words.price.added, { price: money(shown) }) : fill(words.price.included, { price: money(shown) })
  const field = (key: PriceKey) => <PriceField id={`${id}-${key}`} field={key} value={version[key]} currency={currency} problem={priceProblemOf(version, key, currency, problems)} readOnly={disabled} onChange={(value) => set({ [key]: value })} />
  return (
    <Card title={words.price.title}>
      <div className="df-editor-price">
        {field('price')}
        {field('compareAt')}
        {field('cost')}
      </div>
      <div className="df-editor-breakdown">
        <span>{breakdown}</span>
        <Profit version={version} currency={currency} />
      </div>
      <p className="df-editor-hint">{words.price.compareHelp}</p>
      {children}
    </Card>
  )
}
