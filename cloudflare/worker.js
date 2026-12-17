export { RadioPresence } from './presence.js'
import { moderateLetter } from '../shared/moderation.js'

import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto'

const identity = /^[\w-]{16,100}$/
const validId = /^[a-f0-9]{24}$/i
const hash = value => createHash('sha256').update(value).digest('hex')
const json = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
const empty = status => new Response(null,{status})
const publicLetter = row => row && ({id:row.id,body:row.body,country:row.country,shareable:!!row.shareable,hugs:row.hugs || 0})
const columns = "SELECT l.*, (SELECT COUNT(*) FROM reactions WHERE letter=l.id AND kind='hug') AS hugs"
const select = columns + " FROM letters l"
const moderation = columns + ", (SELECT COUNT(*) FROM reactions WHERE letter=l.id AND kind='report') AS reports FROM letters l"

async function rate(db,key,max,seconds) {
  const expires = (Math.floor(Date.now()/1000/seconds)+1)*seconds
  const row = await db.prepare('INSERT INTO limits(key,count,expires) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN limits.expires=excluded.expires THEN limits.count+1 ELSE 1 END, expires=excluded.expires RETURNING count').bind(key,expires).first()
  return row.count <= max
}

async function api(request,env) {
 const url=new URL(request.url), path=url.pathname, db=env.DB, now=Date.now()
 const authorKey=value=>createHmac('sha256',env.SESSION_SECRET).update(value).digest('hex')
 const ip=authorKey(request.headers.get('CF-Connecting-IP') || 'unknown')
 if(path==='/api/presence' && env.PRESENCE) {
  if(request.method!=='GET' || request.headers.get('Upgrade')?.toLowerCase()!=='websocket') return empty(426)
  const origin=request.headers.get('Origin')
  if(origin && origin!==url.origin) return empty(403)
  const id=url.searchParams.get('id')
  if(!/^[a-f0-9]{40}$/.test(id||'')) return empty(400)
  if(!(await env.JOIN_LIMITER.limit({key:ip})).success) return empty(429)
  const author=authorKey('presence:'+id)
  const shard=env.PRESENCE.get(env.PRESENCE.idFromName('radio-'+author[0]))
  return shard.fetch('https://internal/connect',{headers:{Upgrade:'websocket','X-Author':author}})
 }
 const allowed=env.API_LIMITER ? (await env.API_LIMITER.limit({key:ip})).success : await rate(db,'api:'+ip,120,60)
 if(!allowed) return json({error:'The mailbox needs a little rest. Please try again later.'},429)
 if(path==='/api/health') {
  await db.prepare('SELECT 1').first()
  return json({letters:!!env.SESSION_SECRET,presence:true})
 }
 let data={}
 if(['POST','PATCH','DELETE'].includes(request.method)) {
  const raw=await request.text()
  if(new TextEncoder().encode(raw).length>5120) return json({error:'Request too large.'},413)
  try {data=JSON.parse(raw || '{}')} catch {return json({error:'Invalid JSON.'},400)}
  if(!data || typeof data!=='object' || Array.isArray(data)) return empty(400)
 }
 const session=typeof data.session==='string' && identity.test(data.session) ? data.session : null
 if(path==='/api/presence' && request.method==='POST') {
  if(!session || typeof data.tab!=='string' || !identity.test(data.tab) || typeof data.playing!=='boolean') return empty(400)
  const author=authorKey(session)
  if(data.leave) await db.prepare('DELETE FROM presence WHERE tab=? AND author=?').bind(data.tab,author).run()
  else await db.prepare('INSERT INTO presence VALUES (?,?,?,?) ON CONFLICT(tab) DO UPDATE SET author=excluded.author,playing=excluded.playing,expires=excluded.expires').bind(data.tab,author,Number(data.playing),now+75000).run()
  const counts=await db.prepare('SELECT COUNT(DISTINCT author) AS online, COUNT(DISTINCT CASE WHEN playing=1 THEN author END) AS listeners FROM presence WHERE expires>?').bind(now).first()
  return json(counts)
 }
 if(path.startsWith('/api/moderation')) {
  if(!env.MODERATOR_TOKEN || !timingSafeEqual(Buffer.from(hash(request.headers.get('Authorization')||'')),Buffer.from(hash('Bearer '+env.MODERATOR_TOKEN)))) return empty(404)
  if(path==='/api/moderation' && request.method==='GET') {
   const rows=await db.prepare(moderation+" WHERE expiresAt>? AND (status='pending' OR (status='approved' AND EXISTS(SELECT 1 FROM reactions WHERE letter=l.id AND kind='report'))) ORDER BY createdAt LIMIT 100").bind(now).all()
   return json(rows.results.map(row=>({...publicLetter(row),status:row.status,createdAt:new Date(row.createdAt).toISOString(),reports:row.reports})))
  }
  const id=path.split('/')[3]
  if(request.method==='PATCH' && validId.test(id||'') && ['approved','removed'].includes(data.status)) {
   const result=await db.batch([db.prepare('UPDATE letters SET status=? WHERE id=? AND expiresAt>?').bind(data.status,id,now),db.prepare("DELETE FROM reactions WHERE letter=? AND kind='report'").bind(id)])
   return empty(result[0].meta.changes?204:404)
  }
  return empty(404)
 }
 if(path==='/api/letters' && request.method==='POST') {
  if(!await rate(db,'submit:'+ip,6,900)) return json({error:'Please try again later.'},429)
  const {body,country='',shareable=false,website=''}=data
  if(typeof body!=='string' || !session || typeof country!=='string' || typeof shareable!=='boolean' || website) return empty(400)
  const normalized=body.normalize('NFKC').trim(), origin=country.normalize('NFKC').trim()
  if([...normalized].length<20 || [...normalized].length>500 || (origin && !/^[\p{L}\p{M} .’'-]{2,60}$/u.test(origin))) return json({error:'Write between 20 and 500 characters and check the optional country.'},400)
  const status=moderateLetter(normalized,origin)
  if(status==='rejected') return json({error:'Please remove links, personal details, markup or abusive language.'},400)
  const id=randomBytes(12).toString('hex'),deleteToken=randomBytes(32).toString('base64url')
  const result=await db.prepare('INSERT OR IGNORE INTO letters(id,body,country,shareable,author,digest,token,createdAt,expiresAt,status) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id,normalized,origin,Number(shareable),authorKey(session),hash(normalized.toLowerCase().replace(/\s+/g,' ')),hash(deleteToken),now,now+90*86400000,status).run()
  return result.meta.changes?json({id,deleteToken,status},201):json({error:'This letter has already been posted.'},409)
 }
 if(path==='/api/letters/random' && request.method==='POST') {
  if(!session || !Array.isArray(data.exclude??[])) return empty(400)
  let exclude=(data.exclude||[]).slice(0,30).filter(id=>typeof id==='string' && validId.test(id))
  // Random IDs let us seek into the delivery index and wrap at the end.
  const pivot=randomBytes(12).toString('hex')
  const author=authorKey(session)
  const pick=async ids=>{
   const skip=ids.length?' AND id NOT IN ('+ids.map(()=>'?').join(',')+')':''
   const seek=op=>db.prepare(select+" WHERE l.id=(SELECT id FROM letters WHERE status='approved' AND id"+op+"? AND expiresAt>? AND author<>?"+skip+" ORDER BY id LIMIT 1)").bind(pivot,now,author,...ids).first()
   return await seek('>=') ?? seek('<')
  }
  let row=await pick(exclude)
  if(!row && exclude.length>1) row=await pick(exclude.slice(0,1))
  return json({letter:publicLetter(row)})
 }
 const match=path.match(/^\/api\/letters\/([a-f0-9]{24})(?:\/(share|hug|report))?$/i)
 if(!match) return empty(404)
 const [,id,action]=match
 if(action==='share' && request.method==='GET') {
  const row=await db.prepare(select+" WHERE id=? AND status='approved' AND shareable=1 AND expiresAt>?").bind(id,now).first()
  return row?json({letter:publicLetter(row)}):empty(404)
 }
 if(!action && request.method==='DELETE') {
  if(typeof data.deleteToken!=='string' || !identity.test(data.deleteToken)) return empty(400)
  const result=await db.prepare('DELETE FROM letters WHERE id=? AND token=?').bind(id,hash(data.deleteToken)).run()
  return empty(result.meta.changes?204:404)
 }
 if(['hug','report'].includes(action) && request.method==='POST') {
  if(!session) return empty(400)
  if(!await rate(db,'reaction:'+ip,30,900)) return empty(429)
  const author=authorKey(session)
  const insert=db.prepare("INSERT OR IGNORE INTO reactions(letter,author,kind) SELECT id,?,? FROM letters WHERE id=? AND status='approved' AND expiresAt>? AND author<>? AND (SELECT COUNT(*) FROM reactions WHERE letter=? AND kind=?)<1000").bind(author,action,id,now,author,id,action)
  if(action==='report') {
   // Hide reported letters from both random delivery and public links until review.
   const [result]=await db.batch([insert,db.prepare("UPDATE letters SET status='pending' WHERE id=? AND status='approved' AND EXISTS(SELECT 1 FROM reactions WHERE letter=? AND kind='report')").bind(id,id)])
   return json({recorded:!!result.meta.changes})
  }
  const [result,counts]=await db.batch([insert,db.prepare("SELECT COUNT(*) AS hugs FROM reactions WHERE letter=? AND kind='hug'").bind(id)])
  const count=counts.results[0]
  return json({recorded:!!result.meta.changes,...(action==='hug'?count:{})})
 }
 return empty(404)
}

export default {
 async fetch(request,env) {
  try {
   const url=new URL(request.url)
   if(url.pathname.startsWith('/api/')) return await api(request,env)
   if(url.pathname==='/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: '+url.origin+'/sitemap.xml')
   if(url.pathname==='/sitemap.xml') return new Response('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+url.origin+'/</loc></url></urlset>',{headers:{'Content-Type':'application/xml'}})
   const response=await env.ASSETS.fetch(request)
   if(response.headers.get('Content-Type')?.includes('text/html')) {
    const html=(await response.text()).replace('</head>','<link rel="canonical" href="'+url.origin+'/"><meta property="og:url" content="'+url.origin+'/"></head>').replace('content="/art/preview.jpg"','content="'+url.origin+'/art/preview.jpg"')
    return new Response(html,{status:response.status,headers:response.headers})
   }
   return response
  } catch(error) {console.error(error.message);return json({error:'The mailbox could not complete that request.'},500)}
 },
 async scheduled(event,env) {
  await env.DB.batch([
   env.DB.prepare('DELETE FROM letters WHERE expiresAt<=?').bind(Date.now()),
   env.DB.prepare('DELETE FROM presence WHERE expires<=?').bind(Date.now()),
   env.DB.prepare('DELETE FROM limits WHERE expires<=?').bind(Math.floor(Date.now()/1000))
  ])
 }
}
