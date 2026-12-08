import { supabase } from '../supabaseClient'

// 公開してよい鍵（対になる秘密の鍵は Supabase の Secrets にだけ置く）
const VAPID_PUBLIC_KEY = 'BP4Zo-iL2JNmeMj-ElPYpKPmjtY_rjyanFAxQZVnZkCYWz5ZRk8-T0MlZ9ee1JrcaJCKHNGvYQ12m0_SfZh32-M'

const toBytes = (base64url) => {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}

// iPhone はホーム画面に追加したアプリでのみ通知を使える
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => console.error('Service Worker 登録失敗', error))
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.getSubscription()
}

async function saveSubscription(subscription) {
  const { endpoint, keys } = subscription.toJSON()
  const { error } = await supabase.from('kakeibo_push_subscriptions')
    .upsert([{ endpoint, p256dh: keys.p256dh, auth: keys.auth }]).select('endpoint')
  if (error) throw error
}

// 'unsupported' | 'denied' | 'off' | 'on'
export async function getPushState() {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const subscription = await currentSubscription()
  if (!subscription) return 'off'
  // 端末の宛先が変わっていても届くよう、開くたびに保存し直す
  saveSubscription(subscription).catch((error) => console.error('通知の宛先の更新失敗', error))
  return 'on'
}

// 許可を求める画面は、ボタン操作から呼ぶ必要がある
export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied'
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC_KEY) })
  await saveSubscription(subscription)
  return 'on'
}

export async function disablePush() {
  const subscription = pushSupported() && await currentSubscription()
  if (!subscription) return
  const { error } = await supabase.from('kakeibo_push_subscriptions').delete().eq('endpoint', subscription.endpoint)
  if (error) throw error
  await subscription.unsubscribe()
}

export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('kakeibo-push', { body: { kind: 'test' } })
  if (error) throw error
  return data?.sent ?? 0
}
