import test from 'node:test'
import assert from 'node:assert/strict'
import { RadioPresence } from '../cloudflare/presence.js'
import worker from '../cloudflare/worker.js'

test('10,000 distinct visitors across 16 shards with duplicate tabs and stale summaries', async () => {
  const rows = new Map([['expired', { at: Date.now()-80000, online: 10, listeners: 2 }]])
  const totals = new RadioPresence({ storage: {
    put: (key, value) => rows.set(key, value), list: () => rows
  } })
  let requests = 0
  const env = { PRESENCE: { idFromName: name => name, get: () => ({
    fetch: (url, opts) => { requests++; return totals.fetch(new Request(url, opts)) }
  }) } }
  let payload, deliveries = 0
  const tab = (author, playing) => ({
    readyState: 1, deserializeAttachment: () => ({ author, playing }),
    send: data => { payload = data; deliveries++ }
  })
  const shards = Array.from({ length: 16 }, (_, id) => {
    const tabs = Array.from({length:625}, (_, i) => tab(i + id*625, i < 300))
    tabs.push(tab(id*625, false), tab(id*625+624, true), {readyState:3})
    return new RadioPresence({id, getWebSockets: () => tabs, storage: { setAlarm() {} }}, env)
  })
  for (let i = 0; i < 2; i++) for (const shard of shards) await shard.alarm()
  assert.deepEqual(JSON.parse(payload), { online: 10000, listeners: 4816 })
  assert.equal(deliveries, 20064)
  assert.equal(requests, 32)
})

test('presence bypasses D1 and rejects cross-origin connections', async () => {
  const env = { SESSION_SECRET: 'test', JOIN_LIMITER: {limit: () => ({success:true})},
    PRESENCE: {idFromName: name => name, get: name => {
      assert.match(name, /^radio-[0-9a-f]$/)
      return {fetch: () => new Response(null, {status:204})}
    }} }
  const join = origin => worker.fetch(new Request('https://radio.test/api/presence?id='+'a'.repeat(40),
    {headers:{Upgrade:'websocket', Origin:origin}}),env)
  assert.equal((await join('https://other.test')).status,403)
  assert.equal((await join('https://radio.test')).status,204)
})
