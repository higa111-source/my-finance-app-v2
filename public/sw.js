// 通知を受け取って表示する（アプリを閉じていても動く）。
// iPhone は通知を表示しないと購読を取り消すことがあるため、必ず表示する。
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data?.json() ?? {}
  } catch {
    data = { body: event.data?.text() }
  }
  event.waitUntil(self.registration.showNotification(data.title || '家計簿', {
    body: data.body || '',
    icon: 'apple-touch-icon.png',
    data: { url: self.registration.scope },
  }))
})

// 通知をタップしたらアプリを開く
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows[0]) return windows[0].focus()
    return self.clients.openWindow(event.notification.data?.url || './')
  })())
})
