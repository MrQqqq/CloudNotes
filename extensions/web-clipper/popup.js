const $ = (id) => document.getElementById(id)
const status = (text) => {
  $('status').textContent = text
}

function originOf(server) {
  return new URL(server).origin
}

async function request(server, path, body, token) {
  const headers = { 'x-cloudnotes': '1', 'x-xuye': '1', 'content-type': 'application/json' }
  if (token) headers['x-clip-token'] = token
  const res = await fetch(originOf(server) + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '请求失败')
  return data
}

async function ensureHost(server) {
  const origin = originOf(server) + '/*'
  const granted = await chrome.permissions.contains({ origins: [origin] })
  if (granted) return
  const ok = await chrome.permissions.request({ origins: [origin] })
  if (!ok) throw new Error('请允许扩展访问这个 CloudNotes 地址')
}

async function pageClip() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) throw new Error('没有找到当前页面')
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const selected = String(window.getSelection()?.toString() || '').trim()
      const article = document.querySelector('article, main, [role="main"]')
      const excerpt = String(article?.innerText || document.body?.innerText || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 800)
      return {
        title: document.title || location.href,
        url: location.href,
        text: selected,
        excerpt,
      }
    },
  })
  return result
}

async function restore() {
  const saved = await chrome.storage.local.get(['server', 'email', 'token', 'destination'])
  $('server').value = saved.server || 'http://127.0.0.1:4178'
  $('email').value = saved.email || ''
  $('destination').value = saved.destination || 'inbox'
  if (saved.token) $('account').textContent = '已登录，剪藏会写入当前账号。'
  try {
    const page = await pageClip()
    $('title').value = page.title
    $('url').value = page.url
    $('text').value = page.text || page.excerpt
  } catch (e) {
    status(e.message)
  }
}

$('login').onclick = async () => {
  try {
    const server = $('server').value.trim()
    await ensureHost(server)
    await chrome.storage.local.set({ server, email: $('email').value.trim() })
    const account = await request(server, '/api/clip/token', {
      email: $('email').value.trim(),
      password: $('password').value,
    })
    await chrome.storage.local.set({ token: account.token, account: account.id })
    $('account').textContent = '已登录 ' + account.email
    status('登录成功')
  } catch (e) {
    status(e.message)
  }
}

$('save').onclick = async () => {
  try {
    const server = $('server').value.trim()
    await ensureHost(server)
    const saved = await chrome.storage.local.get(['token'])
    await chrome.storage.local.set({
      server,
      destination: $('destination').value,
    })
    const result = await request(
      server,
      '/api/clip',
      {
        title: $('title').value.trim(),
        url: $('url').value.trim(),
        text: $('text').value.trim(),
        excerpt: $('text').value.trim(),
        destination: $('destination').value,
      },
      saved.token,
    )
    status(result.local ? '已保存到本机队列，打开 CloudNotes 后会写入。' : '已保存到 CloudNotes。')
  } catch (e) {
    status(e.message)
  }
}

void restore()
