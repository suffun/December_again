import { moderateLetter } from '../shared/moderation.js'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import mongoose from 'mongoose'
import { Server } from 'socket.io'
import { createServer } from 'node:http'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const app = express()
const server = createServer(app)
const io = new Server(server)
const port = Number(process.env.PORT || 3001)
const trustProxy = Number(process.env.TRUST_PROXY || 0)
if (trustProxy) app.set('trust proxy', trustProxy)
app.disable('x-powered-by')
app.use(express.json({limit:'5kb'}))

const identity = /^[\w-]{16,100}$/
const hash = value => createHash('sha256').update(value).digest('hex')
const secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex')
const authorKey = value => createHmac('sha256', secret).update(value).digest('hex')
const letterSchema = new mongoose.Schema({
  body:{type:String,required:true}, country:String, shareable:Boolean,
  author:{type:String,required:true}, digest:{type:String,required:true,unique:true},
  token:{type:String,required:true}, status:{type:String,enum:['pending','approved','removed'],default:'pending',index:true},
  hugs:{type:[String],default:[]}, reports:{type:[String],default:[]},
  expiresAt:{type:Date,expires:0,required:true},
},{timestamps:true})
const Letter = mongoose.model('Letter',letterSchema)
let indexesReady = false
if (process.env.MONGODB_URI && process.env.SESSION_SECRET) {
  mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:8000})
    .then(() => Letter.init())
    .then(() => { indexesReady = true })
    .catch(error => console.error('Letter database connection failed:',error.name))
}
const ready = () => mongoose.connection.readyState === 1 && indexesReady
const publicLetter = doc => ({id:String(doc._id),body:doc.body,country:doc.country,shareable:doc.shareable,hugs:doc.hugs.length})
const limit = (max,windowMs) => rateLimit({limit:max,windowMs,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'The mailbox needs a little rest. Please try again later.'}})
const commonLimit = limit(120,60_000)
const submissionLimit = limit(6,15*60_000)
const reactionLimit = limit(30,15*60_000)
const validId = (req,res,next) => mongoose.isObjectIdOrHexString(req.params.id) ? next() : res.sendStatus(404)

app.use('/api',(_req,res,next) => {res.set('Cache-Control','no-store');next()},commonLimit)
if (!process.env.MONGODB_URI && process.env.NODE_ENV !== 'production') {
  const {openLocalMailbox} = await import('./local-mailbox.js')
  const mailbox = await openLocalMailbox()
  app.use(['/api/health','/api/letters','/api/moderation'],mailbox.handle)
  server.once('close',()=>mailbox.close())
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>io.close())
  console.log('Persistent local mailbox ready')
}
app.get('/api/health',(_req,res) => res.json({letters:ready(),presence:true}))
app.use('/api/letters',(_req,res,next) => ready() ? next() : res.status(503).json({error:'The mailbox is offline right now.'}))

app.post('/api/letters',submissionLimit,async (req,res) => {
  const {body,country='',session,shareable=false,website=''} = req.body ?? {}
  if (typeof body !== 'string' || typeof session !== 'string' || !identity.test(session) || typeof country !== 'string' || typeof shareable !== 'boolean' || website)
    return res.status(400).json({error:'Please check your letter and try again.'})
  const normalized = body.normalize('NFKC').trim()
  const origin = country.normalize('NFKC').trim()
  if ([...normalized].length<20 || [...normalized].length>500 || (origin && !/^[\p{L}\p{M} .’'-]{2,60}$/u.test(origin)))
    return res.status(400).json({error:'Write between 20 and 500 characters and check the optional country.'})
  const status = moderateLetter(normalized,origin)
  if (status==='rejected')
    return res.status(400).json({error:'Please remove links, personal details, markup or abusive language.'})
  const deleteToken = randomBytes(32).toString('base64url')
  try {
    const doc = await Letter.create({status,body:normalized,country:origin,shareable,author:authorKey(session),
      digest:hash(normalized.toLowerCase().replace(/\s+/g,' ')),token:hash(deleteToken),expiresAt:new Date(Date.now()+90*86400_000)})
    res.status(201).json({id:doc.id,deleteToken,status})
  } catch (error) {
    if (error.code !== 11000) throw error
    res.status(409).json({error:'This letter has already been posted.'})
  }
})
app.post('/api/letters/random',async (req,res) => {
  const {session,exclude=[]} = req.body ?? {}
  if (typeof session !== 'string' || !identity.test(session) || !Array.isArray(exclude)) return res.sendStatus(400)
  const match = { status:'approved', author:{$ne:authorKey(session)}, expiresAt:{$gt:new Date()},
    _id:{$nin:exclude.slice(0,30).filter(id => typeof id === 'string' && mongoose.isObjectIdOrHexString(id)).map(id => new mongoose.Types.ObjectId(id))} }
  let [doc] = await Letter.aggregate([{$match:match},{$sample:{size:1}}])
  if (!doc && match._id.$nin.length>1) {
    match._id.$nin = match._id.$nin.slice(0,1)
    ;[doc] = await Letter.aggregate([{$match:match},{$sample:{size:1}}])
  }
  res.json({letter:doc ? publicLetter(doc) : null})
})
app.get('/api/letters/:id/share', validId, async (req,res) => {
  const doc = await Letter.findOne({_id:req.params.id,status:'approved',shareable:true,expiresAt:{$gt:new Date()}})
  return doc ? res.json({letter:publicLetter(doc)}) : res.sendStatus(404)
})
app.post('/api/letters/:id/:action',reactionLimit,validId,async (req,res) => {
  const {session} = req.body ?? {}
  const field = {hug:'hugs',report:'reports'}[req.params.action]
  if (!['hugs','reports'].includes(field) || typeof session !== 'string' || !identity.test(session)) return res.sendStatus(400)
  const author = authorKey(session)
  const doc = await Letter.findOneAndUpdate({_id:req.params.id,status:'approved',expiresAt:{$gt:new Date()},author:{$ne:author},[field]:{$ne:author},[`${field}.999`]:{$exists:false}},
    {$addToSet:{[field]:author},...(field==='reports'?{$set:{status:'pending'}}:{})},{returnDocument:'after'})
  res.json({recorded:Boolean(doc),hugs:field==='hugs' && doc ? doc.hugs.length : undefined})
})
app.delete('/api/letters/:id',validId,async(req,res) => {
  const token = req.body?.deleteToken
  if (typeof token !== 'string' || !identity.test(token)) return res.sendStatus(400)
  const result = await Letter.deleteOne({_id:req.params.id,token:hash(token)})
  res.sendStatus(result.deletedCount ? 204 : 404)
})
app.use('/api/moderation',(req,res,next) => {
  const token = process.env.MODERATOR_TOKEN
  const authorization = req.get('authorization') || ''
  if (!token || token.length < 24 || !timingSafeEqual(Buffer.from(hash(authorization)),Buffer.from(hash(`Bearer ${token}`)))) return res.sendStatus(404)
  if (!ready()) return res.sendStatus(503)
  next()
})
app.get('/api/moderation',async(_req,res) => {
  const docs = await Letter.find({$or:[{status:'pending'},{status:'approved','reports.0':{$exists:true}}],expiresAt:{$gt:new Date()}}).sort({createdAt:1}).limit(100)
  res.json(docs.map(doc => ({...publicLetter(doc),status:doc.status,reports:doc.reports.length,createdAt:doc.createdAt})))
})
app.patch('/api/moderation/:id',validId,async(req,res) => {
  const {status} = req.body ?? {}
  if (!['approved','removed'].includes(status)) return res.sendStatus(400)
  const result = await Letter.updateOne({_id:req.params.id,expiresAt:{$gt:new Date()}},{$set:{status,reports:[]}})
  res.sendStatus(result.matchedCount ? 204 : 404)
})

const sessions = new Map()
const online = new Map() // Connected tab count per browser session.

function broadcast() {
  io.emit('listeners',new Set(sessions.values().map(session => session.id)).size)
}
io.on('connection',socket => {
  const id = socket.handshake.auth?.session
  if (typeof id !== 'string' || !identity.test(id)) return socket.disconnect()
  const tabs = online.get(id) || 0
  online.set(id,tabs+1)
  if (tabs) socket.emit('online',online.size)
  else io.emit('online',online.size)
  socket.emit('listeners',new Set(sessions.values().map(session => session.id)).size)
  socket.on('presence',playing => {
    if (typeof playing !== 'boolean') return
    const existed = sessions.has(socket.id)
    if (playing) sessions.set(socket.id,{id, last:Date.now()})
    else sessions.delete(socket.id)
    if (playing !== existed) broadcast()
  })
  socket.on('disconnect',() => {
    if (sessions.delete(socket.id)) broadcast()
    const remaining = online.get(id)-1
    if (remaining) online.set(id,remaining)
    else {
      online.delete(id)
      io.emit('online',online.size)
    }
  })
})
setInterval(() => {
  let changed = false
  for (const [id,session] of sessions) if (Date.now()-session.last>65_000) {sessions.delete(id);changed=true}
  if (changed) broadcast()
},10_000).unref()

let publicUrl
if (process.env.PUBLIC_URL) {
  const url = new URL(process.env.PUBLIC_URL)
  if (!['http:','https:'].includes(url.protocol)) throw new Error('PUBLIC_URL requires HTTP or HTTPS.')
  publicUrl = url.origin
}
app.get('/robots.txt',(_req,res) => res.type('text/plain').send(`User-agent: *\nAllow: /\n${publicUrl ? `Sitemap: ${publicUrl}/sitemap.xml\n` : ''}`))
app.get('/sitemap.xml',(_req,res) => publicUrl ? res.type('application/xml').send(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${publicUrl}/</loc></url></urlset>`) : res.sendStatus(404))
app.get('/',async (_req,res,next) => {
  if (!publicUrl) return next()
  const html = await readFile('dist/index.html','utf8').catch(() => null)
  if (!html) return next()
  res.type('html').send(html.replace('</head>',`<link rel="canonical" href="${publicUrl}/"><meta property="og:url" content="${publicUrl}/"></head>`)
    .replace('content="/art/preview.jpg"',`content="${publicUrl}/art/preview.jpg"`))
})
app.use(express.static('dist',{maxAge:'1h'}))
app.use((error,_req,res,_next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500
  if (status === 500) console.error(error.name)
  res.status(status).json({error:'The mailbox could not complete that request.'})
})
server.listen(port,'0.0.0.0',() => console.log(`December, Again listening on ${port}`))
