import { isApiError } from '@dripfunnel/mobile-shared/graphql'
import { Redirect, useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import type { CodeChannel } from '../../api/auth'
import { t } from '../../messages'
import { Button } from '../common/Button'
import { ChoiceRow } from '../common/ChoiceRow'
import { CodeResend } from '../common/CodeResend'
import { resendWaitSeconds } from '../common/codeSend'
import { Eyebrow } from '../common/Eyebrow'
import { Notice } from '../common/Notice'
import { TextField } from '../common/TextField'
import { AuthFrame } from './AuthFrame'
import { flowDeps } from './deps'
import { pendingStore, usePending, type StoreDraft } from './pending'
import { ExpiredSignInError, type NextScreen } from './signInFlow'
import { backToStore, sendSignupCode, signUpErrorText, storeDraftProblem, submitSignupCode, submitStore, subdomainOf } from './signUpFlow'
import { useCountdown } from './useCountdown'

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6)

// PortalAuth su3 and su4 for a Google address with no account (ACCESS.md §2): the store, then the number's code while
// the partner's WhatsApp is on, then "Setting up" while the API makes the store in the same request.
export function SignUpScreen() {
  const router = useRouter()
  const pending = usePending()
  const signUp = pending?.step === 'sign-up' ? pending : null
  const [draft, setDraft] = useState<StoreDraft>(signUp?.draft ?? { storeName: '', subdomain: '', country: '' })
  const [subTouched, setSubTouched] = useState(false)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [building, setBuilding] = useState(false)
  const [wait, restart] = useCountdown(resendWaitSeconds, 0)

  if (!signUp) return <Redirect href="/sign-in" />

  const withNumber = signUp.channels.whatsapp
  const stepLabel = signUp.phase === 'phone' ? t('auth.signUp.stepPhone') : withNumber ? t('auth.signUp.stepStore') : t('auth.signUp.stepStoreLast')

  const go = (next: NextScreen | 'phone') => {
    if (next === 'enrol') router.replace('/enrol')
    if (next === 'second-factor') router.replace('/two-step')
  }

  const run = async (work: () => Promise<void>, makesStore: boolean) => {
    setBusy(true)
    setBuilding(makesStore)
    setError(null)
    setInfo(null)
    try {
      await work()
    } catch (failed) {
      setBuilding(false)
      if (failed instanceof ExpiredSignInError) return router.replace('/sign-in')
      // The partner turned WhatsApp off since the store step: the store step makes the store now.
      if (isApiError(failed, 'STEP_SKIPPED')) {
        backToStore(flowDeps(), true)
        return setInfo(t('auth.signUp.skipped'))
      }
      setError(signUpErrorText(failed))
    } finally {
      setBusy(false)
    }
  }

  const leave = () => {
    pendingStore.clear()
    router.replace('/sign-in')
  }

  if (building) {
    return <AuthFrame title={t('auth.signUp.buildingTitle', { store: draft.storeName.trim() || t('auth.signUp.yourStore') })} sub={t('auth.signUp.buildingSub')}>{null}</AuthFrame>
  }

  const notice = error ? <Notice kind="error" text={error} /> : info ? <Notice text={info} /> : null

  if (signUp.phase === 'phone') {
    const sendCode = (channel?: CodeChannel) =>
      run(async () => {
        const refused = await sendSignupCode(flowDeps(), phone, channel)
        if (refused) {
          setError(refused.text)
          if (refused.wait !== null) restart(refused.wait)
        } else restart()
      }, false)

    if (!signUp.sent) {
      return (
        <AuthFrame title={t('auth.signUp.phoneTitle')} sub={t('auth.signUp.phoneSub')} back onBack={() => backToStore(flowDeps())}>
          <Eyebrow text={stepLabel} />
          {notice}
          <TextField label={t('auth.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder={t('auth.phonePlaceholder')} invalid={error !== null} />
          <Button label={t('auth.signUp.phoneSend')} onPress={() => void sendCode()} busy={busy} />
        </AuthFrame>
      )
    }

    return (
      <AuthFrame
        title={t('auth.signUp.codeTitle')}
        sub={t('auth.signUp.codeSub')}
        back
        onBack={() => {
          pendingStore.set({ ...signUp, sent: null })
          setCode('')
          setError(null)
        }}
      >
        <Eyebrow text={stepLabel} />
        {notice}
        <TextField label={t('auth.code')} value={code} onChangeText={(value) => setCode(digits(value))} code keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} placeholder={t('auth.codePlaceholder')} invalid={error !== null} />
        <CodeResend sent={signUp.sent} channels={signUp.channels} wait={wait} busy={busy} onSend={(channel) => void sendCode(channel)} />
        <Button label={t('auth.signUp.codeVerify')} onPress={() => (code.length === 6 ? void run(async () => go(await submitSignupCode(flowDeps(), code)), true) : setError(t('auth.codeLength')))} busy={busy} />
      </AuthFrame>
    )
  }

  const submit = () => {
    const problem = storeDraftProblem(draft)
    if (problem) return setError(problem)
    void run(async () => go(await submitStore(flowDeps(), draft)), !withNumber)
  }
  const address = subdomainOf(draft)

  return (
    <AuthFrame title={t('auth.signUp.storeTitle')} sub={t('auth.signUp.storeSub', { email: signUp.email })} back onBack={leave}>
      <Eyebrow text={stepLabel} />
      {notice}
      <TextField
        label={t('auth.signUp.storeName')}
        value={draft.storeName}
        onChangeText={(storeName) => setDraft({ ...draft, storeName })}
        autoCapitalize="words"
        placeholder={t('auth.signUp.storePlaceholder')}
        help={t('auth.signUp.storeHelp')}
      />
      <TextField
        label={t('auth.signUp.address')}
        value={subTouched ? draft.subdomain : address}
        onChangeText={(subdomain) => {
          setSubTouched(true)
          setDraft({ ...draft, subdomain: subdomain.toLowerCase() })
        }}
        placeholder={t('auth.signUp.addressPlaceholder')}
        help={signUp.shopDomain && address ? t('auth.signUp.addressHelp', { address: `${address}${signUp.shopLabelSuffix ?? ''}.${signUp.shopDomain}` }) : t('auth.signUp.addressHelpNone')}
      />
      <View accessibilityRole="radiogroup" accessibilityLabel={t('auth.signUp.country')} style={{ gap: 8 }}>
        <Eyebrow text={t('auth.signUp.country')} />
        {signUp.countries.map((country) => (
          <ChoiceRow key={country.code} label={country.name} sub={country.currency} selected={draft.country === country.code} onPress={() => setDraft({ ...draft, country: country.code })} />
        ))}
      </View>
      <Button label={withNumber ? t('auth.signUp.storeContinue') : t('auth.signUp.storeBuild')} onPress={submit} busy={busy} />
    </AuthFrame>
  )
}
