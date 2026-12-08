// 家計簿の PUSH 通知を送る Edge Function（名前: kakeibo-push）。
// 呼び出し元:
//   - DB のトリガー（支出・収入の登録時）: { event_id }
//   - アプリの「テスト通知を送る」: { kind: 'test' }（ログイン中の本人の端末に送る）
// 秘密の鍵は家族タスクと共通の Secrets（VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY）を使う。
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const SITE_URL = 'https://higa111-source.github.io/my-finance-app-v2/'
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

webpush.setVapidDetails(SITE_URL, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!)
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const yen = (n: number) => `¥${Math.round(n).toLocaleString('ja-JP')}`

type Item = { kind: string; big: string | null; small: string | null; note: string | null; amount: number; created_by: string | null }

// 送り先の端末（exceptUser 以外の全員。null なら全員）
async function sendExcept(exceptUser: string | null, message: { title: string; body: string }, onlyUser?: string) {
  let query = db.from('kakeibo_push_subscriptions').select('*')
  if (onlyUser) query = query.eq('user_id', onlyUser)
  else if (exceptUser) query = query.neq('user_id', exceptUser)
  const { data: subs, error } = await query
  if (error) throw error
  let sent = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(message),
        { TTL: 86400 }, // 1日以内に届けられなければ送らない
      )
      sent++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await db.from('kakeibo_push_subscriptions').delete().eq('endpoint', s.endpoint)
      } else {
        console.error('送信失敗', status, (e as Error).message)
      }
    }
  }))
  return sent
}

function buildMessage(who: string, items: Item[]) {
  const label = (k: string) => (k === 'income' ? '収入' : '支出')
  if (items.length === 1) {
    const it = items[0]
    const category = [it.big, it.small].filter(Boolean).join(' / ') || '未分類'
    return {
      title: `${who}${label(it.kind)}を登録しました`,
      body: `${category} ${yen(it.amount)}${it.note ? `（${it.note}）` : ''}`,
    }
  }
  // テンプレートの一括計上は1通にまとめる
  const parts = ['expense', 'income'].map((k) => {
    const rows = items.filter((it) => (it.kind === 'income' ? 'income' : 'expense') === k)
    return rows.length ? `${label(k)}${rows.length}件 ${yen(rows.reduce((s, it) => s + Number(it.amount || 0), 0))}` : ''
  }).filter(Boolean)
  return { title: `${who}テンプレートから${items.length}件を計上しました`, body: parts.join(' / ') }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const { kind, event_id } = await req.json()

    if (kind === 'test') {
      const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
      const { data } = await db.auth.getUser(token)
      if (!data.user) return json({ error: 'login required' }, 403)
      return json({ sent: await sendExcept(null, { title: '家計簿', body: '🔔 テスト通知です' }, data.user.id) })
    }

    if (!Number.isInteger(event_id)) return json({ error: 'bad request' }, 400)
    // 直後の登録に1回だけ送る（DB側で判定し、送信済みの印を付ける）
    const { data: event, error } = await db.rpc('kakeibo_claim_push', { p_event_id: event_id })
    if (error) throw error
    if (!event || event.items.length === 0) return json({ sent: 0 })

    // 名前と絵文字は家族タスクの設定を使い、なければ家計簿に記録された名前を使う
    const { data: member } = event.actor
      ? await db.from('task_members').select('name, emoji').eq('user_id', event.actor).maybeSingle()
      : { data: null }
    const name = member ? `${member.emoji} ${member.name}` : event.items[0].created_by
    const who = name ? `${name}が` : ''
    return json({ sent: await sendExcept(event.actor, buildMessage(who, event.items)) })
  } catch (e) {
    console.error(e)
    return json({ error: 'failed' }, 500)
  }
})
