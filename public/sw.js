// Service worker sederhana: cangkang aplikasi tersedia offline.
// Permintaan ke Supabase (domain lain) tidak pernah disimpan.
const CACHE = 'talkdytalk-v2'
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/')))
    return
  }
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })
      return hit || net
    })
  )
})

// ===== Notifikasi (Web Push) =====
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { title: 'Talk dy Talk', body: e.data ? e.data.text() : '' } }
  const call = d.kind === 'call'
  e.waitUntil((async () => {
    // Bila aplikasi sedang terbuka dan terlihat, pesan/panggilan sudah tampil di dalamnya.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (wins.some((w) => w.visibilityState === 'visible')) return
    await self.registration.showNotification(d.title || 'Talk dy Talk', {
      body: d.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: call ? 'call-' + (d.conversation_id || '') : 'msg-' + (d.conversation_id || ''),
      renotify: true,
      requireInteraction: call,
      vibrate: call ? [300, 150, 300, 150, 300] : [120],
      data: { conversation_id: d.conversation_id || null, kind: d.kind || 'message' },
    })
  })())
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const id = e.notification.data && e.notification.data.conversation_id
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      if ('focus' in w) {
        await w.focus()
        if (id) w.postMessage({ type: 'open-conversation', id })
        return
      }
    }
    await self.clients.openWindow(id ? '/?c=' + encodeURIComponent(id) : '/')
  })())
})
