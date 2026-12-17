// Each browser maps to one of 16 shards, including all of its open tabs.
export function countTabs(sockets) {
  const people = new Map()
  for (const socket of sockets) {
    const { author, playing } = socket.deserializeAttachment()
    people.set(author, playing || people.get(author) || false)
  }
  let listeners = 0
  for (const playing of people.values()) if (playing) listeners++
  return { online: people.size, listeners }
}

export class RadioPresence {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
  }

  async fetch(request) {
    if (request.method === 'POST') {
      // Internal only. A shard replaces its prior snapshot, so retries are harmless.
      const { shard, online, listeners } = await request.json()
      const now = Date.now()
      const kv = this.ctx.storage
      await kv.put(shard, { online, listeners, at: now })
      const totals = { online: 0, listeners: 0 }
      for (const row of (await kv.list()).values()) {
        if (now - row.at > 75000) continue
        totals.online += row.online
        totals.listeners += row.listeners
      }
      return Response.json(totals)
    }
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ author: request.headers.get('X-Author'), playing: false })
    await this.changed()
    return new Response(null, { status: 101, webSocket: client })
  }

  // Coalesce bursts of joins, pauses and disconnects into one broadcast.
  async changed() {
    const next = Date.now() + 2000
    const pending = await this.ctx.storage.getAlarm()
    if (pending === null || pending > next) await this.ctx.storage.setAlarm(next)
  }

  async webSocketMessage(socket, message) {
    if (message !== '0' && message !== '1') return socket.close(1008, 'Invalid status')
    const state = socket.deserializeAttachment()
    const playing = message === '1'
    if (state.playing === playing) return
    socket.serializeAttachment({ ...state, playing })
    await this.changed()
  }

  webSocketClose(socket) {
    if (socket.readyState !== 3) socket.close(1000)
    return this.changed()
  }
  webSocketError() { return this.changed() }

  async alarm() {
    const sockets = this.ctx.getWebSockets().filter(socket => socket.readyState === 1)
    if (sockets.length) await this.ctx.storage.setAlarm(Date.now() + 30000)
    const ns = this.env.PRESENCE
    const response = await ns.get(ns.idFromName('totals')).fetch('https://internal/totals', {
      method: 'POST',
      body: JSON.stringify({ shard: this.ctx.id.toString(), ...countTabs(sockets) })
    })
    if (!response.ok) throw new Error('Presence summary unavailable')
    const payload = await response.text()
    for (const socket of sockets) {
      try { socket.send(payload) } catch { /* The tab closed during aggregation. */ }
    }
  }
}
