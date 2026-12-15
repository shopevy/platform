import { useLocalSearchParams } from 'expo-router'
import { OrderScreen } from '../../../features/orders/OrderScreen'

export default function Order() {
  const { id, confirming } = useLocalSearchParams<{ id: string; confirming?: string }>()
  return <OrderScreen key={id} orderId={id} confirming={confirming === '1'} />
}
