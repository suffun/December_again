import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { getPlatformProxy } from 'wrangler'
import worker from '../cloudflare/worker.js'

export async function openLocalMailbox() {
  const path = '.wrangler/local-mailbox'
  await mkdir(path,{recursive:true,mode:0o700})
  const local = await getPlatformProxy({persist:{path},remoteBindings:false,envFiles:[]})
  const db = local.env.DB
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)').run()
    const files = (await readdir('migrations')).filter(name=>name.endsWith('.sql')).sort()
    for (const name of files) {
      if (await db.prepare('SELECT name FROM local_migrations WHERE name=?').bind(name).first()) continue
      const sql = (await readFile('migrations/'+name,'utf8')).replace(/^--.*$/gm,'')
      const statements = sql.split(';').filter(part=>part.trim()).map(part=>db.prepare(part))
      await db.batch([...statements,db.prepare('INSERT INTO local_migrations VALUES (?)').bind(name)])
    }
    // Preserve anonymous authors across restarts without loading any live credentials.
    await db.prepare('CREATE TABLE IF NOT EXISTS local_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run()
    await db.prepare("INSERT OR IGNORE INTO local_settings VALUES ('secret',?)").bind(randomBytes(32).toString('hex')).run()
    const secret = await db.prepare("SELECT value FROM local_settings WHERE key='secret'").first('value')
    const env = {DB:db,SESSION_SECRET:secret,MODERATOR_TOKEN:process.env.MODERATOR_TOKEN}
    const clean = () => worker.scheduled({},env)
    await clean()
    const timer = setInterval(()=>clean().catch(error=>console.error('Local cleanup failed',error.name)),3600000)
    timer.unref()
    return {
      async handle(req,res) {
        const headers = {'CF-Connecting-IP':req.ip}
        if (req.headers.authorization) headers.Authorization=req.headers.authorization
        const request = new Request('http://localhost'+req.originalUrl,{
          method:req.method,headers,
          body:['GET','HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body)
        })
        const response = await worker.fetch(request,env)
        res.status(response.status).set(Object.fromEntries(response.headers)).send(await response.text())
      },
      async close() {
        clearInterval(timer)
        await local.dispose()
      }
    }
  } catch(error) {
    await local.dispose()
    throw error
  }
}
