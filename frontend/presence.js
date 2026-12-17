export function connectPresence(id, state, update) {
  const url = new URL('/api/presence', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('id', id)
  let socket, retry, watchdog
  let attempts = 0
  function emit() {
    if (socket?.readyState === WebSocket.OPEN) socket.send(state.current ? '1' : '0')
  }
  function stop() {
    clearTimeout(retry)
    clearTimeout(watchdog)
    const old = socket
    socket = null
    old?.close()
  }
  function reconnect() {
    stop()
    update(null, null)
    const delay = Math.min(30000, 1000 * 2 ** attempts++)
    retry = setTimeout(start, delay * (1 + Math.random()))
  }
  function start() {
    if (socket) return
    clearTimeout(retry)
    try { socket = new WebSocket(url) } catch { return reconnect() }
    const current = socket
    watchdog = setTimeout(reconnect, 90000)
    current.onopen = () => { if (socket === current) emit() }
    current.onclose = () => { if (socket === current) reconnect() }
    current.onmessage = event => {
      if (socket !== current) return
      const { online, listeners } = JSON.parse(event.data)
      attempts = 0
      clearTimeout(watchdog)
      watchdog = setTimeout(reconnect, 90000)
      update(online, listeners)
    }
  }
  addEventListener('pagehide', stop)
  addEventListener('pageshow', start)
  start()
  return {
    connected: true, emit,
    disconnect() {
      removeEventListener('pagehide', stop)
      removeEventListener('pageshow', start)
      stop()
    }
  }
}
