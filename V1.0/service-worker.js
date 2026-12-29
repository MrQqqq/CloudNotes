const cacheName = 'cloudnotes-SHELL_VERSION'
const files = SHELL_FILES
// Activate only once the entire new shell is available. Active editors keep running until the next navigation.
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => (k.startsWith('xuye-') || k.startsWith('cloudnotes-')) && k !== cacheName)
              .map((k) => caches.delete(k)),
          ),
        ),
    ]),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (
    url.origin !== location.origin ||
    e.request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/downloads/')
  )
    return
  const path = e.request.mode === 'navigate' ? '/index.html' : url.pathname
  if (files.includes(path))
    e.respondWith(caches.open(cacheName).then(async (c) => (await c.match(path)) || fetch(e.request)))
})
self.addEventListener('push', (event) => {
  const msg = event.data?.json()
  if (msg)
    event.waitUntil(
      self.registration.showNotification('CloudNotes · 计划提醒', {
        body: msg.body,
        icon: '/icon-192.png',
        tag: msg.id,
        data: { id: msg.id },
      }),
    )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const id = event.notification.data?.id
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const current = list.find((c) => new URL(c.url).pathname === '/')
      if (current) {
        current.postMessage({ task: id })
        return current.focus()
      }
      return self.clients.openWindow('/?task=' + encodeURIComponent(id || ''))
    }),
  )
})
