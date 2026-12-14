import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Modal, StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { useTheme } from '@dripfunnel/mobile-shared/theme'
import type { FastrrOffer } from '../../../api/fastrr'
import { t } from '../../../messages'
import { ScreenHeader } from '../../common/ui'
import { fallbackUrlOf, fastrrLoadLimitMs, fastrrPage, messageOf, navigationOf, storeOrigin } from './rules'

export type WindowEnd = { kind: 'exit' } | { kind: 'failed' } | { kind: 'order'; orderId: string }

type Props = { offer: FastrrOffer; token: string; host: string; onEnd: (end: WindowEnd) => void; limitMs?: number }

/** Fastrr's window, full screen in a web view on the store's origin; it ends once, when closed, failed or paid. */
export function FastrrWindow({ offer, token, host, onEnd, limitMs = fastrrLoadLimitMs }: Props) {
  const { colors } = useTheme()
  const ended = useRef(false)
  const opened = useRef(false)
  const latest = useRef(onEnd)
  latest.current = onEnd
  const html = useMemo(() => fastrrPage({ scriptUrl: offer.scriptUrl, stylesUrl: offer.stylesUrl, token, fallbackUrl: fallbackUrlOf(host) }), [offer.scriptUrl, offer.stylesUrl, token, host])

  const end = useCallback((how: WindowEnd) => {
    if (ended.current) return
    ended.current = true
    latest.current(how)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!opened.current) end({ kind: 'failed' })
    }, limitMs)
    return () => clearTimeout(timer)
  }, [limitMs, end])

  /** True when the web view may go on to this address. */
  const follow = (url: string): boolean => {
    const where = navigationOf(url, host)
    if (where.kind === 'order') end({ kind: 'order', orderId: where.orderId })
    else if (where.kind === 'store') end({ kind: 'failed' })
    return where.kind === 'load'
  }

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => end({ kind: 'exit' })}>
      <View style={[styles.screen, { backgroundColor: colors.page }]}>
        <ScreenHeader title={t('checkout.fastrr.title')} onBack={() => end({ kind: 'exit' })} />
        <WebView
          source={{ html, baseUrl: `${storeOrigin(host)}/` }}
          originWhitelist={['https://*', 'http://*', 'about:*']}
          onMessage={(event) => {
            const message = messageOf(event.nativeEvent.data)
            if (message === 'opened') opened.current = true
            else if (message) end({ kind: message })
          }}
          // An iframe (Fastrr's own window) loads freely; only the page itself is followed.
          onShouldStartLoadWithRequest={(request) => (request.isTopFrame === false ? true : follow(request.url))}
          // Android doesn't ask the above for every redirect, so where the page ended up is checked too.
          onNavigationStateChange={(state) => void follow(state.url)}
          onError={() => end({ kind: 'failed' })}
          accessibilityLabel={t('checkout.fastrr.title')}
          style={styles.screen}
        />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({ screen: { flex: 1 } })
