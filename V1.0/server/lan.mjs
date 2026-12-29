import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { BlockList } from 'node:net'
import { fail } from './db.mjs'

function interfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, rows]) =>
    rows
      .filter(
        (r) =>
          !r.internal &&
          r.family === 'IPv4' &&
          /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(r.address) &&
          r.cidr,
      )
      .map((r) => ({ name, ip: r.address, bits: Number(r.cidr.split('/')[1]) })),
  )
}

// This listener exists only in the desktop launcher. It shares the same
// database and dispatch loop as localhost, and closes when its owner signs out.
export function desktopConnection(app, port, isActive) {
  let active = null
  function local(req) {
    return (
      req.socket.remoteAddress === '127.0.0.1' &&
      req.socket.localAddress === '127.0.0.1' &&
      ['localhost:' + req.socket.localPort, '127.0.0.1:' + req.socket.localPort].includes(req.get('host'))
    )
  }
  function stop() {
    if (!active) return
    const { server, timer } = active
    active = null
    clearInterval(timer)
    server.close()
    server.closeAllConnections()
  }
  function status(req) {
    if (!local(req)) fail(403, '仅允许在本机管理连接')
    return {
      choices: interfaces().map(({ name, ip }) => ({ name, ip })),
      active: active && { url: active.url, expires: active.expires },
    }
  }
  async function set(req) {
    status(req)
    if (req.body.ip === null) {
      stop()
      return status(req)
    }
    const iface = interfaces().find((x) => x.ip === req.body.ip)
    if (!iface) fail(400, '请选择当前可用的网络地址')
    if (active) fail(409, '已有临时连接，请先关闭')
    const host = iface.ip + ':' + port
    const network = new BlockList()
    network.addSubnet(iface.ip, Math.max(8, iface.bits), 'ipv4')
    const expires = Date.now() + 3600000
    const server = createServer((request, response) => {
      if (
        active?.server !== server ||
        Date.now() >= expires ||
        !network.check(request.socket.remoteAddress, 'ipv4') ||
        request.headers.host !== host
      ) {
        response.writeHead(403)
        return response.end()
      }
      request.temporaryLan = true
      app(request, response)
    })
    const timer = setInterval(() => {
      if (Date.now() >= expires || !isActive(req.s.id)) stop()
    }, 5000).unref()
    active = { server, timer, url: 'http://' + host, expires }
    try {
      await new Promise((ok, reject) => {
        server.once('error', reject)
        server.listen(port, iface.ip, ok)
      })
    } catch {
      stop()
      fail(409, '该地址无法启动，端口可能已被占用')
    }
    return status(req)
  }
  return { local, status, set, stop }
}
