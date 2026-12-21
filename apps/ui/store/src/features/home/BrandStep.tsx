import { useEffect, useId, useState } from 'react'
import { skipBrand } from '../../api/home'
import { uploadPhoto } from '../../api/productEditor'
import { loadBrand, saveBrand } from '../../api/storefront'
import { messages } from '../../messages'
import { brandFormOf, brandInputOf } from '../storefront/brandDraft'

const words = messages.home.setup.brand

export interface BrandStepProps {
  shopName: string
  /** `home.setup.brand`: the brand has a logo, so the button reads Change before the brand is read. */
  done: boolean
  /** The logo was put off for later (`home.setup.brandSkipped`). */
  skipped: boolean
  onDone: () => void
  onSkipped: () => void
}

/**
 * "Add your logo" on Home's checklist (FIRST-RELEASE §5): uploads into the storefront brand, keeping every other brand
 * field as saved. The favicon is set in Site settings.
 */
export const BrandStep = ({ shopName, done, skipped, onDone, onSkipped }: BrandStepProps) => {
  const id = useId()
  const [busy, setBusy] = useState<'logo' | 'skip' | null>(null)
  const [added, setAdded] = useState(done)
  const [failed, setFailed] = useState<string | null>(null)

  // A logo added before (in Site settings, or on an earlier visit) completes the step.
  useEffect(() => {
    let current = true
    loadBrand().then(
      (b) => current && Boolean(b?.logoAssetId) && setAdded(true),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [])
  useEffect(() => {
    if (added) onDone()
  }, [added, onDone])

  const upload = async (file: File) => {
    setBusy('logo')
    setFailed(null)
    try {
      const stored = await uploadPhoto(file)
      if (!stored.ok) throw new Error(stored.code)
      const form = brandFormOf(await loadBrand())
      await saveBrand(brandInputOf({ ...form, shopName: form.shopName.trim() || shopName, logoAssetId: stored.assetId }))
      setAdded(true)
    } catch {
      setFailed(words.error)
    } finally {
      setBusy(null)
    }
  }

  const skip = () => {
    setBusy('skip')
    setFailed(null)
    skipBrand(true).then(onSkipped, () => setFailed(words.skipError)).finally(() => setBusy(null))
  }

  const note = added ? words.logoAdded : skipped ? words.skipped : words.later
  return (
    <>
      <p className="df-setup-note" role="status">
        {note}
      </p>
      {failed && (
        <p className="df-setup-alert" role="alert">
          {failed}
        </p>
      )}
      <div className="df-setup-actions">
        <label className={`df-button df-home-step-upload${added ? '' : ' df-home-step-upload--empty'}`} htmlFor={`${id}-logo`}>
          {busy === 'logo' ? words.uploading : added ? words.changeLogo : words.logo}
          <input
            id={`${id}-logo`}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="df-visually-hidden"
            disabled={busy !== null}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void upload(file)
            }}
          />
        </label>
        {!added && !skipped && (
          <button type="button" className="df-setup-skip" disabled={busy !== null} onClick={skip}>
            {words.skip}
          </button>
        )}
      </div>
    </>
  )
}
