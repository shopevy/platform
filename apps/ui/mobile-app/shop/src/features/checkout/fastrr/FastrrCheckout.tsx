import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '@dripfunnel/mobile-shared/theme'
import { fastrrOperation, startFastrr, type FastrrOffer } from '../../../api/fastrr'
import { useShop } from '../../../api/ShopContext'
import { t, type MessageKey } from '../../../messages'
import { errorKey } from '../../common/errors'
import { Button } from '../../common/ui'
import { useAction } from '../../common/useAction'
import { useOperation } from '../../common/useOperation'
import { FastrrWindow, type WindowEnd } from './FastrrWindow'

/** Fastrr's refusals and the window's failure in the checkout's words; the rest are the app's usual error words. */
export const fastrrErrorKey = (code: string): MessageKey => {
  switch (code) {
    case 'METHOD_UNAVAILABLE':
      return 'checkout.fastrr.methodUnavailable'
    case 'AGE_CONFIRMATION_REQUIRED':
      return 'checkout.fastrr.ageRequired'
    case 'NOT_CONNECTED':
      return 'checkout.fastrr.unavailable'
    case 'WINDOW_FAILED':
      return 'checkout.fastrr.failed'
    default:
      return errorKey(code)
  }
}

/** "Checkout with Shiprocket" above the store's own steps, for a store that offers it; nothing at all for one that doesn't. */
export function FastrrCheckout() {
  const offer = useOperation(fastrrOperation())
  if (offer.state.status !== 'ready' || !offer.state.data) return null
  return <Express offer={offer.state.data} />
}

function Express({ offer }: { offer: FastrrOffer }) {
  const router = useRouter()
  const { colors, radii } = useTheme()
  const { client, host, signedIn, keepOrderToken } = useShop()
  const start = useAction()
  const [token, setToken] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const open = async () => {
    setFailed(false)
    const started = await start.run(() => startFastrr(client))
    if (started) setToken(started.value)
  }

  // The order is placed by Fastrr's webhook a little later, so its screen waits for it; a guest's is read with this cart's token.
  const ended = (how: WindowEnd) => {
    setToken(null)
    if (how.kind === 'failed') setFailed(true)
    if (how.kind !== 'order') return
    const show = () => router.replace({ pathname: '/orders/[id]', params: { id: how.orderId, confirming: '1' } })
    if (signedIn) show()
    else void keepOrderToken(how.orderId).catch(() => undefined).then(show)
  }

  const error = failed ? 'WINDOW_FAILED' : start.error
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.card }]}>
      <Text style={{ color: colors.textStrong, fontSize: 14 }}>{t('checkout.fastrr.lead')}</Text>
      <Button saves label={t('checkout.fastrr.action')} busy={start.busy} onPress={() => void open()} />
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 14 }}>
          {t(fastrrErrorKey(error))}
        </Text>
      ) : null}
      <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>{t('checkout.fastrr.or')}</Text>
      {token ? <FastrrWindow offer={offer} token={token} host={host} onEnd={ended} /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: 10, padding: 14, borderWidth: 1 },
})
