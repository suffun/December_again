import {getPlatformProxy} from 'wrangler'
import worker from '../cloudflare/worker.js'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const token=randomUUID(),sender=randomUUID(),reader=randomUUID()
const mf=await getPlatformProxy({persist:false})
try{
const db=mf.env.DB
for (const name of readdirSync('migrations').filter(name=>name.endsWith('.sql')).sort()) {
  const migration=readFileSync('migrations/'+name,'utf8').replace(/^--.*$/gm,'')
  for(const sql of migration.split(';').filter(x=>x.trim())) await db.prepare(sql).run()
}
async function call(path,body,status=200,method='POST',mod=false){
 const res=await worker.fetch(new Request('http://localhost/api/'+path,{method,headers:{'Content-Type':'application/json',...(mod?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}),{DB:db,SESSION_SECRET:token,MODERATOR_TOKEN:token})
 assert.equal(res.status,status,path+' '+res.status)
 return res.json().catch(()=>null)
}
const receive=async session=>(await call('letters/random',{session,exclude:[]})).letter
const message={session:sender,body:'I hope a snowy evening brings a little peace to you.',country:'India',shareable:false,website:''}
const sent=await call('letters',message,201)
assert.equal(sent.status,'approved')
assert.equal(await receive(sender),null)
const letter=await receive(reader)
assert.equal(letter.id,sent.id);assert.equal(letter.body,message.body);assert.equal(letter.country,message.country);assert.ok(!letter.deleteToken)
console.log('PASS automatic approval, sender exclusion, second listener received correct letter')
await call('letters',message,409)
await call('letters',{...message,body:'Please email hello@example.com for more information.'},400)
await call('letters/'+sent.id+'/share',undefined,404,'GET')
await call('letters/'+sent.id,{deleteToken:randomUUID()},404,'DELETE')
assert.equal((await receive(reader)).id,sent.id)
console.log('PASS duplicate rejection, contact screening, private sharing and deletion protection')
await call('letters/'+sent.id,{deleteToken:sent.deleteToken},204,'DELETE')
assert.equal(await receive(reader),null)
console.log('PASS sender deletion')
const flagged=await call('letters',{...message,body:'Click here to win a winter giveaway!',shareable:true},201)
assert.equal(flagged.status,'pending')
assert.equal(await receive(reader),null)
await call('letters/'+flagged.id+'/share',undefined,404,'GET')
await call('moderation/'+flagged.id,{status:'approved'},404,'PATCH')
assert.equal(await receive(reader),null)
await call('moderation/'+flagged.id,{status:'approved'},204,'PATCH',true)
assert.equal((await receive(reader)).id,flagged.id)
console.log('PASS spam held until manual approval')
assert.equal((await call('letters/'+flagged.id+'/share',undefined,200,'GET')).letter.id,flagged.id)
assert.equal((await call('letters/random',{session:reader,exclude:[flagged.id]})).letter,null)
assert.equal((await call('letters/'+flagged.id+'/report',{session:reader})).recorded,true)
assert.equal(await receive(reader),null)
await call('letters/'+flagged.id+'/share',undefined,404,'GET')
const queue=await call('moderation',undefined,200,'GET',true)
assert.equal(queue[0].reports,1)
assert.equal(queue[0].status,'pending')
await call('moderation/'+flagged.id,{status:'removed'},204,'PATCH',true)
assert.equal(await receive(reader),null)
await call('letters/'+flagged.id+'/share',undefined,404,'GET')
console.log('PASS opt-in sharing, recent exclusion, reporting and removal')
const presence=(tab,playing,leave=false)=>call('presence',{session:sender,tab,playing,leave})
const tab=randomUUID(),other=randomUUID()
assert.deepEqual(await presence(tab,true),{online:1,listeners:1})
assert.deepEqual(await presence(other,false),{online:1,listeners:1})
assert.deepEqual(await presence(tab,false,true),{online:1,listeners:0})
await db.prepare('UPDATE presence SET expires=0').run()
await worker.scheduled({},{DB:db})
assert.equal((await db.prepare('SELECT count(*) AS n FROM presence').first()).n,0)
console.log('PASS unique listeners across tabs and scheduled cleanup')
}finally{await mf.dispose()}
