'use client'

import { Fragment, memo, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { addressFields, fillFromPlace, type AddressDraft, type AddressField, type FieldProblem } from '../../checkout/address'
import { countryOptions, joinPhone, splitPhone } from '../../checkout/phone'
import type { Translate } from '../../platform/i18n/i18n'
import { PinOnMap } from './pin'

// The checkout's and the account's form controls (ARCHITECTURE §2.1 `ui/headless`): a theme may not write <form> or
// <input> (§3.4), so core renders them, unstyled, with the theme's classes and words.

type Styled = { className?: string | undefined }

/** A form that hands its fields over on submit; nothing is posted, so a step's Continue and Enter both work. */
export const Form = ({ onSubmit, label, className, children }: Styled & { onSubmit: () => void; label?: string; children: ReactNode }) => (
  <form
    className={className}
    aria-label={label}
    noValidate
    onSubmit={(e) => {
      e.preventDefault()
      onSubmit()
    }}
  >
    {children}
  </form>
)

/** A submit button for core's Form. */
export const SubmitButton = ({ children, disabled, className }: Styled & { children: ReactNode; disabled?: boolean }) => (
  <button type="submit" className={className} disabled={disabled}>
    {children}
  </button>
)

export type TextFieldProps = Styled & {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'email' | 'tel' | 'password' | 'date'
  autoComplete?: string
  inputMode?: 'text' | 'email' | 'tel' | 'numeric'
  /** Words after the label, such as "Optional". */
  note?: string | undefined
  hint?: string | undefined
  /** What's wrong with it, in the theme's words; the field is marked invalid while it is set. */
  error?: string | null | undefined
  maxLength?: number
  /** Takes focus when it appears, for a field that opens after the shopper pressed something (WCAG 2.4.3). */
  autoFocus?: boolean
  /** Marks the field required for a screen reader (`aria-required`), and for the eye when `requiredMark` is given. */
  required?: boolean
  /** The theme's mark for a required field, shown after the label. */
  requiredMark?: string | undefined
  /** A password field's show and hide button names ("Show password", "Hide password"), in the theme's words; it needs both, and with only one the field is unchanged (#1731). */
  showLabel?: string | undefined
  hideLabel?: string | undefined
  /** The password field's input and button together, and the button: the theme lays them out and styles them (docs/storefront/ARCHITECTURE.md §2.1). */
  revealClassName?: string | undefined
  toggleClassName?: string | undefined
}

const eye = (off: boolean) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {off ? <path d="M3 3l18 18" /> : null}
  </svg>
)

/** Moves focus into the field it is given on mount, when asked. */
const useFocusOnMount = (wanted: boolean | undefined) => {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (wanted) input.current?.focus()
  }, [wanted])
  return input
}

/** A labelled text field with its hint and its error, each tied to it for screen readers. */
export const TextField = ({ label, value, onChange, type = 'text', autoComplete, inputMode, note, hint, error, maxLength = 200, autoFocus, required, requiredMark, showLabel, hideLabel, revealClassName, toggleClassName, className }: TextFieldProps) => {
  const id = useId()
  const [shown, setShown] = useState(false)
  const reveal = type === 'password' && Boolean(showLabel && hideLabel)
  const input = useFocusOnMount(autoFocus)
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ')
  return (
    <span className={className}>
      <label htmlFor={id}>
        {label}
        {required && requiredMark ? <span aria-hidden="true"> {requiredMark}</span> : null}
        {note ? <small> {note}</small> : null}
      </label>
      {reveal ? (
        <span className={revealClassName}>
          <input ref={input} id={id} type={shown ? 'text' : 'password'} value={value} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={described || undefined} onChange={(e) => onChange(e.target.value)} />
          <button type="button" className={toggleClassName} aria-label={shown ? hideLabel : showLabel} onClick={() => setShown(!shown)}>
            {eye(shown)}
          </button>
        </span>
      ) : (
        <input ref={input} id={id} type={type} value={value} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={described || undefined} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint ? <small id={`${id}-hint`}>{hint}</small> : null}
      {error ? (
        <small id={`${id}-error`} role="alert">
          {error}
        </small>
      ) : null}
    </span>
  )
}

export type PhoneFieldProps = Omit<TextFieldProps, 'type' | 'inputMode' | 'maxLength'> & {
  /** The country a new number starts in, by ISO 3166 code: the store's, or the address's. */
  country: string
  /** The country code dropdown's name for screen readers, in the theme's words. */
  codeLabel: string
  locale: string
  /** The class of the country code and the number together. */
  groupClassName?: string | undefined
  required?: boolean
  requiredMark?: string | undefined
}

/** The chosen code alone fits the closed dropdown; the list names each country for finding it by typing. */
// Memoised: ~245 options would otherwise re-render on every keystroke in the form around them.
const CountryOptions = memo(({ locale, chosen }: { locale: string; chosen: string }) =>
  countryOptions(locale).map((o) => (
    <option key={o.country} value={o.country}>
      {o.country === chosen ? `+${o.dial}` : `${o.name} (+${o.dial})`}
    </option>
  )),
)

/** A mobile number as a country code dropdown and the number; it hands back one value, `+` and the code first. */
export const PhoneField = ({ label, value, onChange, country, codeLabel, locale, autoComplete = 'tel', note, hint, error, autoFocus, required, requiredMark, className, groupClassName }: PhoneFieldProps) => {
  const id = useId()
  const input = useFocusOnMount(autoFocus)
  const [picked, setPicked] = useState<string | null>(null)
  const split = splitPhone(value, picked ?? country)
  const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ')
  return (
    <span className={className}>
      <label htmlFor={id}>
        {label}
        {required && requiredMark ? <span aria-hidden="true"> {requiredMark}</span> : null}
        {note ? <small> {note}</small> : null}
      </label>
      <span className={groupClassName}>
        <select
          aria-label={codeLabel}
          value={split.country}
          onChange={(e) => {
            setPicked(e.target.value)
            onChange(joinPhone(e.target.value, split.national))
          }}
        >
          {split.country ? null : <option value="">+</option>}
          <CountryOptions locale={locale} chosen={split.country} />
        </select>
        <input ref={input} id={id} type="tel" value={split.national} autoComplete={autoComplete} inputMode="tel" maxLength={20} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={described || undefined} onChange={(e) => onChange(joinPhone(split.country, e.target.value))} />
      </span>
      {hint ? <small id={`${id}-hint`}>{hint}</small> : null}
      {error ? (
        <small id={`${id}-error`} role="alert">
          {error}
        </small>
      ) : null}
    </span>
  )
}

/** One choice of several, as radio buttons in a fieldset: each option's content is the theme's. */
export const Choices = <V extends string>({ legend, value, options, onChange, className, optionClassName, chosenClassName }: Styled & { legend: string; value: V | null; options: readonly { value: V; content: ReactNode }[]; onChange: (value: V) => void; optionClassName?: string | undefined; chosenClassName?: string | undefined }) => {
  const name = useId()
  return (
    <fieldset className={className}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className={o.value === value ? (chosenClassName ?? optionClassName) : optionClassName}>
          <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.content}
        </label>
      ))}
    </fieldset>
  )
}

/** The delivery address's fields for its country (address.ts), with core's labels; the theme gives the country list. */
export const AddressFields = ({ value, onChange, countries, errors, t, locale, fieldClassName, phoneClassName, className }: Styled & {
  value: AddressDraft
  onChange: (value: AddressDraft) => void
  countries: readonly string[]
  errors: Partial<Record<AddressField, FieldProblem>>
  t: Translate
  locale: string
  fieldClassName?: string
  /** PhoneField's `groupClassName`. */
  phoneClassName?: string
}) => {
  const id = useId()
  const names = new Intl.DisplayNames([locale], { type: 'region' })
  const problem = (p: FieldProblem | undefined) => (p === 'required' ? t('address.required') : p === 'invalid' ? t('address.invalid') : null)
  const root = useRef<HTMLDivElement>(null)
  // The phone is the last field, so it takes focus on a refused Continue only when nothing above it is wrong.
  useEffect(() => {
    if (errors.phone === 'required' && Object.keys(errors).length === 1) root.current?.querySelector<HTMLInputElement>('input[type="tel"]')?.focus()
  }, [errors])
  const countryField = (
    <span className={fieldClassName}>
            <label htmlFor={id}>
              {t('address.country')}
              <span aria-hidden="true"> {t('address.requiredMark')}</span>
            </label>
            <select id={id} value={value.country} aria-required autoComplete="shipping country" aria-invalid={errors.country ? true : undefined} aria-describedby={errors.country ? `${id}-error` : undefined} onChange={(e) => onChange({ ...value, country: e.target.value })}>
              {value.country ? null : <option value="">{t('address.chooseCountry')}</option>}
              {(countries.includes(value.country) || !value.country ? countries : [value.country, ...countries]).map((c) => (
                <option key={c} value={c}>
                  {names.of(c) ?? c}
                </option>
              ))}
            </select>
            {errors.country ? (
              <small id={`${id}-error`} role="alert">
                {problem(errors.country)}
              </small>
            ) : null}
          </span>
  )
  return (
    <div className={className} ref={root}>
      <PinOnMap
        value={value.pin ?? null}
        onChange={(pin, place) => onChange({ ...fillFromPlace(value, place ?? null, countries), pin })}
        address={[value.line1, value.line2, value.city, value.region, value.postalCode].map((p) => p.trim()).filter(Boolean).join(', ')}
        country={value.country}
        t={t}
        locale={locale}
        className={fieldClassName}
      />
      {addressFields(value.country).map((f) => {
        const input =
        f.field === 'phone' ? (
          <PhoneField
            key={f.field}
            label={t(f.label)}
            required
            requiredMark={t('address.requiredMark')}
            value={value.phone}
            country={value.country}
            codeLabel={t('address.countryCode')}
            locale={locale}
            autoComplete={f.autoComplete}
            error={errors.phone === 'invalid' ? t('address.phoneInvalid') : errors.phone === 'required' ? t('address.phoneRequired') : null}
            onChange={(phone) => onChange({ ...value, phone })}
            className={fieldClassName}
            groupClassName={phoneClassName}
          />
        ) : (
          <TextField
            key={f.field}
            label={t(f.label)}
            note={f.optional ? t('address.optional') : undefined}
            required={!f.optional}
            requiredMark={t('address.requiredMark')}
            value={value[f.field]}
            autoComplete={f.autoComplete}
            error={problem(errors[f.field])}
            onChange={(v) => onChange({ ...value, [f.field]: v })}
            className={fieldClassName}
          />
        )
        return f.field === 'postalCode' ? (
          <Fragment key={f.field}>
            {input}
            {countryField}
          </Fragment>
        ) : (
          input
        )
      })}
    </div>
  )
}
