import { BrandFileImage } from './BrandFileImage'
import { appFiles, brandBackgrounds, brandCorners, brandFiles, brandFonts, type BrandFile, type Branding } from '../../api/branding'
import { fill, messages } from '../../messages'
import type { BrandDraft, DraftField } from './brandDraft'
import { brandPresets, presetOf } from './brandPresets'

const words = messages.branding.look

export interface LookTabProps {
  draft: BrandDraft
  invalid: readonly DraftField[]
  disabled: boolean
  uploading: BrandFile | null
  onChange: (look: Branding['look']) => void
  onUpload: (file: BrandFile, picked: File) => void
}

const appHints: Partial<Record<BrandFile, string>> = words.appHints

const FileRows = ({ files, accept, draft, uploading, disabled, onRemove, onUpload }: { files: readonly BrandFile[]; accept: string; draft: BrandDraft; uploading: BrandFile | null; disabled: boolean; onRemove: (file: BrandFile) => void; onUpload: (file: BrandFile, picked: File) => void }) => (
  <ul className="df-brand-files">
    {files.map((file) => (
      <li key={file}>
        <strong>{words.files[file]}</strong>
        {appHints[file] && <span className="df-field-hint">{appHints[file]}</span>}
        {uploading === file ? (
          <code className="df-muted" role="status">
            {words.uploading}
          </code>
        ) : draft.look.files[file] ? (
          <BrandFileImage className="df-brand-thumb" src={`/api/uploads/brand-file?key=${encodeURIComponent(draft.look.files[file])}`} alt={words.files[file]} fallback={<code className="df-muted">{words.fileFailed}</code>} />
        ) : (
          <code className="df-muted">{words.noFile}</code>
        )}
        <label className={disabled ? 'df-brand-replace df-brand-replace--off' : 'df-brand-replace'}>
          {draft.look.files[file] ? words.replace : words.upload}
          <input
            type="file"
            accept={accept}
            className="df-visually-hidden"
            aria-label={fill(draft.look.files[file] ? words.replaceLabel : words.uploadLabel, { file: words.files[file] })}
            disabled={disabled}
            onChange={(event) => {
              const picked = event.target.files?.[0]
              if (picked) onUpload(file, picked)
              event.target.value = ''
            }}
          />
        </label>
        {draft.look.files[file] && (
          <button type="button" className="df-brand-remove" disabled={disabled} aria-label={fill(words.removeLabel, { file: words.files[file] })} onClick={() => onRemove(file)}>
            {words.remove}
          </button>
        )}
      </li>
    ))}
  </ul>
)

const Swatches = ({ primary, accent }: { primary: string; accent: string }) => (
  <span className="df-brand-swatches" aria-hidden="true">
    <span style={{ background: primary }} />
    <span style={{ background: accent }} />
  </span>
)

// A choice of themes (§8.1); colours saved before the themes stay until one is picked.
const ColourPresets = ({ primary, accent, disabled, onPick }: { primary: string; accent: string; disabled: boolean; onPick: (colours: { primary: string; accent: string }) => void }) => {
  const picked = presetOf(primary, accent)
  return (
    <fieldset className="df-brand-presets">
      <legend>{words.colours}</legend>
      <p className="df-field-hint">{words.coloursHint}</p>
      <div className="df-brand-preset-cards">
        {brandPresets.map((preset) => (
          <label key={preset.key} className="df-brand-preset">
            <input type="radio" name="brand-preset" className="df-visually-hidden" checked={picked?.key === preset.key} disabled={disabled} onChange={() => onPick({ primary: preset.primary, accent: preset.accent })} />
            <Swatches primary={preset.primary} accent={preset.accent} />
            <strong>{words.presets[preset.key]}</strong>
            <span className="df-muted">
              {words.primary} {preset.primary} · {words.accent} {preset.accent}
            </span>
          </label>
        ))}
      </div>
      {!picked && (
        <p className="df-brand-current">
          <Swatches primary={primary} accent={accent} />
          <span>
            {words.current} {primary} · {accent}
          </span>
        </p>
      )}
    </fieldset>
  )
}

// The look (§8.1): name, colour theme, font, corners, background, the four files
// and the mobile app's three (#495).
export const LookTab = ({ draft, invalid, disabled, uploading, onChange, onUpload }: LookTabProps) => {
  const set = (patch: Partial<Branding['look']>) => onChange({ ...draft.look, ...patch })
  const remove = (file: BrandFile) => set({ files: { ...draft.look.files, [file]: '' } })
  return (
    <section className="df-panel df-brand-card" aria-label={messages.branding.tabs.look}>
      <div className="df-field">
        <label htmlFor="brand-product">{words.productName}</label>
        <input id="brand-product" type="text" value={draft.look.productName} maxLength={60} disabled={disabled} aria-invalid={invalid.includes('productName')} onChange={(event) => set({ productName: event.target.value })} />
      </div>
      <ColourPresets primary={draft.look.primary} accent={draft.look.accent} disabled={disabled} onPick={set} />
      <div className="df-brand-row df-brand-row--three">
        <div className="df-field">
          <label htmlFor="brand-font">{words.font}</label>
          <select id="brand-font" value={draft.look.font} disabled={disabled} onChange={(event) => set({ font: brandFonts.find((font) => font === event.target.value) ?? draft.look.font })}>
            {brandFonts.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="brand-corners">{words.corners}</label>
          <select id="brand-corners" value={draft.look.corner} disabled={disabled} onChange={(event) => set({ corner: brandCorners.find((corner) => corner === event.target.value) ?? draft.look.corner })}>
            {brandCorners.map((corner) => (
              <option key={corner} value={corner}>
                {words.cornerNames[corner]}
              </option>
            ))}
          </select>
        </div>
        <div className="df-field">
          <label htmlFor="brand-background">{words.background}</label>
          <select id="brand-background" value={draft.look.background} disabled={disabled} onChange={(event) => set({ background: brandBackgrounds.find((background) => background === event.target.value) ?? draft.look.background })}>
            {brandBackgrounds.map((background) => (
              <option key={background} value={background}>
                {words.backgrounds[background]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <FileRows files={brandFiles} accept="image/svg+xml,image/png" draft={draft} uploading={uploading} disabled={disabled} onRemove={remove} onUpload={onUpload} />
      <div className="df-brand-group" role="group" aria-labelledby="brand-app-group">
        <span id="brand-app-group" className="df-eyebrow">
          {words.appGroup}
        </span>
        <p className="df-field-hint">{words.appGroupHint}</p>
        <FileRows files={appFiles} accept="image/png" draft={draft} uploading={uploading} disabled={disabled} onRemove={remove} onUpload={onUpload} />
      </div>
    </section>
  )
}
