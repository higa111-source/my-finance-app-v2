import { useEffect, useState } from 'react'
import useSubmitLock from '../../hooks/useSubmitLock'
import { disablePush, enablePush, getPushState, sendTestPush } from '../../lib/push'

const STATE_TEXT = {
  loading: '確認中...',
  unsupported: 'Safari で開いている間は使えません。共有ボタンから「ホーム画面に追加」し、追加したアイコンから開いてください。',
  denied: '通知が許可されていません。iPhone の「設定」→「通知」→「家計簿」で許可してください。',
  off: 'この端末では通知はオフです',
  on: 'この端末で通知を受け取ります',
}
const BUTTON = 'rounded-lg bg-orange-500 px-3 py-2 text-sm font-bold text-white disabled:opacity-50'

function PushSettings() {
  const { busy, run } = useSubmitLock()
  const [state, setState] = useState('loading')
  const [message, setMessage] = useState('')

  useEffect(() => {
    getPushState().then(setState, (error) => {
      console.error('通知の状態の確認失敗', error)
      setState('off')
    })
  }, [])

  const act = (task, failText) => run(async () => {
    setMessage('')
    try {
      await task()
      return true
    } catch (error) {
      console.error(failText, error)
      setMessage(`❌ ${failText}`)
      return false
    }
  })

  return (
    <section className="mx-4 mt-4 flex flex-col gap-2 rounded-xl bg-white p-4">
      <h2 className="text-sm font-bold text-gray-700">通知</h2>
      <p className="text-xs text-gray-500">相手が支出・収入を登録したときに通知します（金額も表示されます）。</p>
      <p className={`text-sm ${state === 'on' ? 'font-bold text-orange-600' : 'text-gray-600'}`}>{STATE_TEXT[state]}</p>
      <div className="flex flex-wrap gap-2">
        {state === 'off' && (
          <button type="button" disabled={busy} className={BUTTON}
            onClick={() => act(async () => setState(await enablePush()), '通知をオンにできませんでした')}>通知をオンにする</button>
        )}
        {state === 'on' && (
          <>
            <button type="button" disabled={busy} className={BUTTON}
              onClick={() => act(async () => {
                const sent = await sendTestPush()
                setMessage(sent > 0 ? '✅ テスト通知を送りました' : '❌ 送り先が見つかりません。通知をオンにし直してください')
              }, 'テスト通知を送れませんでした')}>テスト通知を送る</button>
            <button type="button" disabled={busy} className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-600"
              onClick={() => act(async () => { await disablePush(); setState('off') }, '通知をオフにできませんでした')}>オフにする</button>
          </>
        )}
      </div>
      {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
    </section>
  )
}

export default PushSettings
