import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ChevronRight, Copy, Flag, Heart, Mail, MessageCircle, Radio, Search, Send, Share2, Snowflake, X } from 'lucide-react'
import gsap from 'gsap'
import { ambientOptions } from './sound.js'
import { useStored } from './player.js'
import { stations } from './stations.js'

export function IconButton({icon:Icon,label,active,onClick,className='',...rest}) {
  return <button type="button" className={`icon-button ${className} ${active ? 'selected' : ''}`} title={label} aria-label={label} onClick={onClick} {...rest}><Icon aria-hidden="true" size={19}/></button>
}

export function Panel({name,title,close,paper=false,reduced,children}) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    const animation = reduced ? null : gsap.fromTo(element,{opacity:0,y:16,scale:.98},{opacity:1,y:0,scale:1,duration:.28,ease:'power2.out',clearProps:'all'})
    return () => {animation?.kill();element.close()}
  },[name,reduced])
  return <dialog ref={dialog} aria-labelledby="panel-title" className={`panel ${paper ? 'paper' : ''}`} onCancel={event=>{event.preventDefault();close()}} onClick={event=>{if(event.target===event.currentTarget) close()}}>
    <div className="panel-inner">
      <header className="panel-head"><div className="panel-title"><span className="eyebrow">{paper ? 'December post' : 'December, Again'}</span><h2 id="panel-title">{title}</h2></div><IconButton icon={X} label="Close" onClick={close}/></header>
      {children}
    </div>
  </dialog>
}

export function StationPanel({station,tune}) {
  const detent = Math.min(stations.findIndex(item=>item.id===station.id),5)
  return <>
    <div className="dial" aria-label={station.fm ? `${station.fm} FM` : 'All stations'}><div className="dial-ticks"/><i style={{left:`${detent*20}%`}}/><div className="dial-labels">{stations.filter(s=>s.fm).map(s=><span key={s.id}>{s.fm}</span>)}</div></div>
    <div className="panel-list">{stations.map(item=><button className={`station-option ${station.id === item.id ? 'current' : ''}`} key={item.id} onClick={()=>tune(item.id)}>
      <span className="frequency">{item.fm ? `${item.fm} FM` : 'ALL'}</span><span><strong>{item.name}</strong><small>{item.note}</small></span><ChevronRight size={16}/>
    </button>)}</div>
  </>
}

export function TrackList({songs,selected,choose,favorites,save,empty='There are no tracks here yet.'}) {
  return <div className="panel-list track-list">{songs.length ? songs.map(song=><div className={`track-row ${selected===song.id ? 'current' : ''}`} key={song.id}>
    <button className="track-choice" onClick={()=>choose(song)}><img loading="lazy" src={song.thumbnail} alt=""/><span><strong>{song.title}</strong><small>{song.artist}</small></span></button>
    <IconButton icon={Heart} label={favorites.includes(song.id) ? 'Remove from favorites' : 'Save to favorites'} active={favorites.includes(song.id)} onClick={()=>save(song.id)}/>
  </div>) : <p className="empty-state">{empty}</p>}</div>
}

export function Playlist({songs,...props}) {
  const [query,setQuery] = useState('')
  return <><label className="search"><Search size={17}/><input type="search" placeholder="Find a song or artist…" value={query} onChange={event=>setQuery(event.target.value)}/></label>
    <TrackList {...props} songs={songs.filter(song=>`${song.title} ${song.artist}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))} empty="No recordings match this search."/>
  </>
}

export async function request(path, method='GET', body) {
  let response
  try {
    response = await fetch(path,{method,signal:AbortSignal.timeout(20000),headers:body ? {'Content-Type':'application/json'} : undefined,body:body ? JSON.stringify(body) : undefined})
  } catch {
    throw new Error('The mailbox couldn’t connect. Check your connection and try again.')
  }
  if(response.status===204) return {}
  const result = await response.json().catch(()=>({}))
  if(response.status===404 && path.endsWith('/share')) throw new Error('This letter is private, under review or no longer available.')
  if (!response.ok) throw new Error(result.error || 'The mailbox could not complete that request.')
  return result
}

export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text)
  const field = document.createElement('textarea')
  field.style.position='fixed'
  field.style.opacity='0'
  ;(document.querySelector('dialog[open]') || document.body).append(field)
  field.value=text
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Clipboard unavailable')
}

async function shareLetter(letter) {
  const url = new URL(`/?letter=${letter.id}`,location.href)
  const canvas = document.createElement('canvas')
  canvas.width=1080;canvas.height=1920
  const ctx=canvas.getContext('2d')
  const image = new Image()
  image.src='/art/town-mobile.webp'
  await image.decode()
  ctx.drawImage(image,0,0,1080,1920)
  ctx.fillStyle='#f2e2bf'
  ctx.fillRect(105,250,870,1250)
  ctx.strokeStyle='#8b4a40'
  ctx.lineWidth=3
  ctx.strokeRect(125,270,830,1210)
  ctx.fillStyle='#7b383c'
  ctx.textAlign='center'
  ctx.font='65px Georgia, serif'
  ctx.fillText('December, Again',540,420,750)
  ctx.font='32px Georgia, serif'
  ctx.fillText(letter.country ? `From a stranger in ${letter.country}` : 'From a stranger',540,508,750)
  ctx.textAlign='left'
  ctx.fillStyle='#4b2d27'
  ctx.font='36px system-ui, sans-serif'
  let y=620
  for(const paragraph of letter.body.split('\n')) {
    let line=''
    for(const word of paragraph.split(/\s+/)) {
      const next=line ? line+' '+word : word
      if(ctx.measureText(next).width>725 && line) {
        ctx.fillText(line,177,y,725)
        y+=51
        line=word
      } else line=next
    }
    ctx.fillText(line,177,y,725)
    y+=51
  }
  ctx.font='26px system-ui, sans-serif'
  ctx.textAlign='center'
  ctx.fillText(url.hostname,540,1422,740)
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value ? resolve(value) : reject(new Error('The postcard could not be created.')),'image/png'))
  const file=new File([blob],'december-letter-postcard.png',{type:blob.type})
  if(navigator.canShare?.({files:[file]})) {
    try {await navigator.share({files:[file],url:url.href});return}
    catch(error) {if(error.name==='AbortError') return}
  }
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob);link.download=file.name;link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}

export function LetterPanel({sent,setSent,draft,setDraft,session,saved,save,initial='write',sharedId}) {
  const [tab,setTab] = useState(sharedId ? 'receive' : initial)
  const {note,country,shareable}=draft
  const edit=patch=>setDraft(current=>({...current,...patch}))
  const [letter,setLetter] = useState(null)
  const [recent,setRecent] = useStored('received',[])
  const [busy,setBusy] = useState(false)
  const [result,setResult] = useState('')
  const [looked,setLooked] = useState(false)
  const [sealed,setSealed] = useState(false)
  const count = [...note].length

  useEffect(() => {
    if (!sharedId) return
    let current=true
    request(`/api/letters/${sharedId}/share`).then(data => {if(current) setLetter(data.letter)})
      .catch(error=>{if(current) setResult(error.message)})
    return () => {current=false}
  },[sharedId])

  async function act(work) {
    setBusy(true)
    setResult('')
    try {await work()}
    catch(error) {setResult(error.message)}
    finally {setBusy(false)}
  }
  function switchTab(value) {
    setTab(value)
    setResult('')
    setSealed(false)
  }
  function receive() {
    return act(async()=>{
      const data = await request('/api/letters/random','POST',{session,exclude:recent})
      if (data.letter) setLetter(data.letter)
      else if(letter) setResult('No other letters yet. You can keep reading this one.')
      setLooked(true)
      if(data.letter) setRecent(ids=>[data.letter.id,...ids.filter(id=>id!==data.letter.id)].slice(0,30))
    })
  }
  function submit(event) {
    event.preventDefault()
    const website = new FormData(event.currentTarget).get('website')
    return act(async()=>{
      const data=await request('/api/letters','POST',{session,body:note,country,shareable,website})
      setSent(entries=>[{id:data.id,deleteToken:data.deleteToken},...entries])
      setDraft(current=>current===draft ? {note:'',country:'',shareable:false} : current)
      setSealed(data.status==='approved' ? 'approved' : 'pending')
    })
  }
  return <>
    <div className="letter-tabs">{[['write','Write a letter'],['receive','Receive a letter'],['saved','Saved letters']].map(([id,label])=><button key={id} aria-pressed={tab===id} disabled={busy} onClick={()=>switchTab(id)}>{label}</button>)}</div>
    {tab==='write' && (sealed ? <div className="sealed-letter">
      <div className="envelope" aria-hidden="true">
        <span className="enclosure">Dear stranger,</span>
        <span className="flap"/>
        <div className="wax"><Snowflake size={22}/></div>
      </div>
      <div role="status"><p>Your letter is sealed.</p><small>{sealed==='approved' ? 'A stranger can open your letter now.' : 'Your letter is waiting for review before a stranger can open it.'}</small></div><button className="text-button" onClick={()=>setSealed(false)}>Write another letter</button></div> : <form className="letter-form" onSubmit={submit}>
      <p className="handwritten">Somewhere in the world, someone might need your words tonight.</p>
      <label className="sr-only" htmlFor="letter">Your Christmas letter</label>
      <textarea id="letter" disabled={busy} aria-describedby="letter-count" value={note} onChange={event=>edit({note:[...event.target.value].slice(0,500).join('')})} placeholder={'Dear stranger,\n\nI hope the next year is a little kinder.'} required/>
      <div className="letter-meta"><label>Country <small>(optional)</small><input disabled={busy} value={country} onChange={event=>edit({country:event.target.value})} maxLength={60} placeholder="e.g. Japan"/></label><span id="letter-count" className="letter-count">{[...note.trim()].length<20 ? '20 characters minimum' : count+' / 500'}</span></div>
      <label className="check"><input type="checkbox" disabled={busy} checked={shareable} onChange={event=>edit({shareable:event.target.checked})}/>Let readers share a public link to this letter</label>
      <label className="trap" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off"/></label>
      <button className="action" disabled={busy || [...note.trim()].length<20}><Send size={15}/> {busy?'Sealing…':'Seal & Send'}</button>
    </form>)}
    {tab==='receive' && <div className="received">
      {letter ? <>
        <div className="stamp"><Snowflake size={23}/></div>
        <p className="from">{letter.country ? `From a stranger in ${letter.country}` : 'From a stranger'}</p>
        <blockquote key={letter.id} className="opened-letter">{letter.body}</blockquote>
        <div className="wrap-actions">
          <button className="text-button" disabled={busy} onClick={()=>act(async()=>{const data=await request(`/api/letters/${letter.id}/hug`,'POST',{session});setResult(data.recorded ? 'A little warmth sent.' : 'A hug was already recorded or is unavailable.')})}><Heart size={15}/> Send a hug</button>
          <button className="text-button" onClick={()=>save(letter)}><Mail size={15}/>{saved.some(entry=>entry.id===letter.id) ? 'Remove from saved' : 'Save letter'}</button>
          {letter.shareable && <button className="text-button" onClick={()=>act(async()=>{await shareLetter(letter);setResult('Letter shared or postcard downloaded.')})}><Share2 size={15}/> Share</button>}
          <button className="text-button" disabled={busy} onClick={()=>act(async()=>{const data=await request(`/api/letters/${letter.id}/report`,'POST',{session});if(data.recorded){setLetter(null);setLooked(false)};setResult(data.recorded ? 'Letter hidden and sent for review.' : 'This report was already recorded or is unavailable.')})}><Flag size={15}/> Report</button>
        </div>
      </> : <p className="handwritten">{looked ? 'No new letters from other listeners right now. Try again later.' : 'Open a letter from somewhere else in December.'}</p>}
      <div className="wrap-actions"><button className="action" disabled={busy} onClick={receive}><Mail size={15}/>{busy ? 'Checking…' : letter ? 'Receive another' : 'Open a letter'}</button><button className="text-button" onClick={()=>switchTab('write')}>Write to the community</button></div>
    </div>}
    {tab==='saved' && <><SavedLetters saved={saved} save={save}/>
      {!!sent.length && <section className="sent"><h3>Letters you sent</h3>{sent.map(item=><div key={item.id}><span>Letter {item.id.slice(-5)}</span><button disabled={busy} className="text-button" onClick={()=>act(async()=>{await request(`/api/letters/${item.id}`,'DELETE',{deleteToken:item.deleteToken});setSent(entries=>entries.filter(entry=>entry.id!==item.id));setResult('Letter deleted.')})}>Delete letter</button></div>)}</section>}
    </>}
    <p className="feedback" aria-live="polite">{result}</p>
  </>
}

export function SavedLetters({saved,save}) {
  return saved.length ? <div className="saved-letters">{saved.map(letter=><article key={letter.id}><div>{letter.country ? `From a stranger in ${letter.country}` : 'From a stranger'}</div><blockquote>{letter.body}</blockquote><button className="text-button" onClick={()=>save(letter)}>Remove from saved</button></article>)}</div> : <p className="empty-state">Your saved letters will stay here on this device.</p>
}

export function SoundPanel({snow,setSnow,reduced,setReduced,ambient,toggleAmbient,settings,setSettings}) {
  return <div className="settings">
    <label className="setting-switch"><span>Snowfall</span><input type="checkbox" checked={snow} onChange={event=>setSnow(event.target.checked)}/></label>
    <label className="setting-switch"><span>Low-motion mode</span><input type="checkbox" checked={reduced} onChange={event=>setReduced(event.target.checked)}/></label>
    <section><h3>Ambient sounds</h3><p>Pause the radio and listen to the town instead.</p>
      <button className="action" onClick={toggleAmbient}>{ambient ? 'Stop ambience' : 'Start ambience'}</button>
      {ambientOptions.map(([id,label])=><label className="setting-slider" key={id}><span>{label}</span><input type="range" min="0" max="1" step=".01" value={settings[id] || 0} onChange={event=>setSettings(values=>({...values,[id]:Number(event.target.value)}))}/></label>)}
    </section>
  </div>
}

async function makePostcard(station,song) {
  const canvas = document.createElement('canvas')
  canvas.width=1080;canvas.height=1920
  const ctx=canvas.getContext('2d')
  const image = new Image()
  image.src='/art/town-mobile.webp'
  await image.decode()
  const scale = Math.max(1080/image.width,1920/image.height)
  const w = image.width*scale, h = image.height*scale
  ctx.drawImage(image,(1080-w)/2,(1920-h)/2,w,h)
  const shade=ctx.createLinearGradient(0,0,0,1200)
  shade.addColorStop(0,'#101d2bea');shade.addColorStop(.68,'#101d2bba');shade.addColorStop(1,'#101d2b25')
  ctx.fillStyle=shade;ctx.fillRect(0,0,1080,1920)
  ctx.strokeStyle='#d8ae70';ctx.lineWidth=2;ctx.strokeRect(36,36,1008,1848)
  ctx.fillStyle='#f3e8d2';ctx.textAlign='center'
  await document.fonts.load('96px "Cormorant Garamond"')
  ctx.font='96px "Cormorant Garamond", Georgia';ctx.fillText('December, Again',540,360,955)
  ctx.font='30px Georgia';ctx.fillText('Currently listening to',540,480)
  ctx.font='63px "Cormorant Garamond", Georgia';ctx.fillText(song?.title || station.name,540,580,900)
  ctx.font='34px Georgia';ctx.fillText(song?.artist || '',540,638,840)
  ctx.font='28px Georgia';ctx.fillText(station.name,540,720,840)
  ctx.fillText(new Date().toLocaleDateString(undefined,{dateStyle:'long'}),540,786)
  ctx.fillText('Come spend a little December with me.',540,861,840)
  ctx.fillText(location.hostname,540,918,840)
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob ? resolve(blob) : reject(new Error('The postcard could not be created.')),'image/png'))
}

export function SharePanel({song,station}) {
  const [kind,setKind]=useState('site')
  const [message,setMessage]=useState('')
  const url=new URL('/',location.href)
  if(kind==='song' && song) url.searchParams.set('song',song.id)
  if(kind==='station') url.searchParams.set('station',station.id)
  const content='Come spend a little December with me.'
  async function sharePostcard(native) {
    try {
      const blob=await makePostcard(station,song)
      const file=new File([blob],'december-again-postcard.png',{type:blob.type})
      if(native && navigator.canShare?.({files:[file]})) return await navigator.share({files:[file]})
      const link=document.createElement('a')
      link.href=URL.createObjectURL(blob);link.download=file.name;link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),3000)
      setMessage('Postcard downloaded.')
    } catch(error) { if(error.name!=='AbortError') setMessage('The postcard could not be shared.') }
  }
  return <div className="share-content"><p>{content}</p>
    <label className="setting-slider">Link to<select value={kind} onChange={event=>setKind(event.target.value)}><option value="site">December, Again</option><option value="station">This station</option><option value="song" disabled={!song}>This song</option></select></label>
    <div className="wrap-actions">
      <button className="action" onClick={()=>copyText(url.href).then(()=>setMessage('Link copied.'),()=>setMessage(url.href))}><Copy size={16}/> Copy link</button>
      {navigator.share && <button className="text-button" onClick={()=>navigator.share({title:'December, Again — Christmas Radio',text:content,url:url.href}).catch(()=>{})}><Share2 size={16}/> Share</button>}
      <a className="text-button" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(content+' '+url.href)}`}><MessageCircle size={16}/> WhatsApp</a>
      <a className="text-button" target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(content)}&url=${encodeURIComponent(url.href)}`}>Post on X</a>
    </div>
    <hr/><button className="text-button" onClick={()=>sharePostcard(false)}><ArrowDownToLine size={16}/> Download story postcard</button>
    {navigator.share && <button className="text-button" onClick={()=>sharePostcard(true)}><Share2 size={16}/> Share story postcard</button>}
    <p className="feedback" aria-live="polite">{message}</p>
  </div>
}

export function About({clear}) {
  const [confirm,setConfirm]=useState(false)
  return <div className="about">
    <p className="about-intro">For everyone who misses how Christmas used to feel.</p>
    <p>A little winter radio and a mailbox for strangers. Stay as long as you like.</p>
    <details><summary>How does the radio work?</summary><p>Music plays directly in your browser as MP3 audio (royalty-free recordings by Kevin MacLeod, incompetech.com, licensed under CC BY 4.0). Press Space for play or pause, left and right to change tracks, or M to mute.</p></details>
    <details><summary>What happens to my letter?</summary><p>Letters that pass automatic checks are available immediately. Flagged letters wait for review. We store your words, optional country, a pseudonymous author identifier, and abuse reports for up to 90 days. Rate limits temporarily use your network address. Hosting providers may keep operational logs. Saving a letter stores a copy on your device. Only opted-in letters have public share links.</p><p>Use the deletion button under Saved letters on the device where you sent it.</p></details>
    <details><summary>How are listeners counted?</summary><p>Each browser counts once while its player reports that the music is playing. The count updates when someone pauses, disconnects, or stops sending playback heartbeats.</p></details>
    <details><summary>Where are my preferences stored?</summary><p>Favorites, saved letters, deletion tokens and preferences stay in this browser. Clearing local data also removes access to those deletion tokens.</p>
      <button className="text-button" onClick={()=>confirm ? clear() : setConfirm(true)}>{confirm ? 'Confirm clearing this device' : 'Clear this device’s data'}</button>
    </details>
    <p className="about-signature"><Radio size={15}/> Stay a little longer.</p>
  </div>
}
