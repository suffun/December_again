// Exercise the Cloudflare API locally without production credentials or persistent writes.
import express from 'express'
import {getPlatformProxy} from 'wrangler'
import {readFileSync,readdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import worker from '../cloudflare/worker.js'

const local=await getPlatformProxy({persist:false})
const env={DB:local.env.DB,SESSION_SECRET:randomUUID()}
for(const file of readdirSync('migrations').filter(name=>name.endsWith('.sql')).sort()){
  const sql=readFileSync('migrations/'+file,'utf8').replace(/^--.*$/gm,'')
  for(const statement of sql.split(';').filter(part=>part.trim())) await env.DB.prepare(statement).run()
}
const app=express()
app.use(express.static('.wrangler/preview-dist',{maxAge:0}))
app.use(express.text({type:'*/*',limit:'6kb'}))
app.use('/api',async(req,res)=>{
  const request=new Request('http://127.0.0.1:4176'+req.originalUrl,{method:req.method,body:req.body||undefined})
  const response=await worker.fetch(request,env)
  res.status(response.status).set(Object.fromEntries(response.headers)).send(await response.text())
})
const server=app.listen(4176,'127.0.0.1',()=>console.log('Local preview at http://127.0.0.1:4176/ — temporary mailbox'))
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  server.close()
  await local.dispose()
})
