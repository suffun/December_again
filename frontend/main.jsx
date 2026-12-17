import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { io } from 'socket.io-client'
import { AudioLines, CircleHelp, Disc3, Expand, Heart, Mail, Minimize, Pause, Play, Repeat2, Repeat1, Share2, Shuffle, SkipBack, SkipForward, Wind, Snowflake, Sparkles, Volume2, VolumeX } from 'lucide-react'
import catalogue from './catalogue.json'
import { stations, stationTracks } from './stations.js'
import { stored, timeLabel, useRadio, useStored } from './player.js'
import { seasonalMessage, Snow, snowfallSetting } from './scene.jsx'
import { createAmbience } from './sound.js'
import { About, IconButton, LetterPanel, Panel, Playlist, SavedLetters, SharePanel, SoundPanel, StationPanel, TrackList } from './panels.jsx'
import { connectPresence } from './presence.js'
import './style.css'

const tracks = catalogue.filter(song => ['title-checked', 'oembed-confirmed', 'embeddable'].includes(song.availability))
const trackById = new Map(tracks.map(track => [track.id, track]))
const params = new URLSearchParams(location.search)
const linkedSong = trackById.get(params.get('song'))
const linkedStation = stations.find(item => item.id === params.get('station'))
const linkedLetter = /^[a-f0-9]{24}$/i.test(params.get('letter') || '') ? params.get('letter') : null
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), byte => byte.toString(16).padStart(2, '0')).join('')
const session = stored('session', null) || randomId()
try { localStorage.setItem('december.session', JSON.stringify(session)) } catch { }

function orderTracks(items, firstId, randomize, recent) {
  const pool = items.filter(song => song.id !== firstId)
  const first = items.find(song => song.id === firstId)
  const result = first ? [first] : []
  while (pool.length) {
    const previous = result.at(-1)
    const candidates = pool.map((song, index) => ({ song, index }))
    const differentArtist = candidates.filter(({ song }) => song.artist !== previous?.artist)
    const available = differentArtist.length ? differentArtist : candidates
    let chosen = available[0]
    if (randomize) {
      const fresh = available.filter(({ song }) => !recent.includes(song.id))
      const preferred = fresh.length ? fresh : available
      const varied = preferred.filter(({ song }) => song.mood !== previous?.mood)
      const choices = varied.length && Math.random() < .6 ? varied : preferred
      chosen = choices[Math.floor(Math.random() * choices.length)]
    }
    result.push(pool.splice(chosen.index, 1)[0])
  }
  return result
}

function useListeners(playing) {
  const [count, setCount] = useState(null)
  const [online, setOnline] = useState(null)
  const socketRef = useRef(null)
  const stateRef = useRef(playing)
  stateRef.current = playing
  useEffect(() => {
    if (import.meta.env.VITE_CLOUDFLARE === 'true') {
      if (import.meta.env.VITE_LOCAL_PREVIEW !== 'true') {
        // Separate public identifier so mailbox credentials never enter URLs.
        const id = stored('presence', null) || randomId()
        try { localStorage.setItem('december.presence', JSON.stringify(id)) } catch { }
        const channel = connectPresence(id, stateRef, (total, listening) => {
          setOnline(total)
          setCount(listening)
        })
        socketRef.current = channel
        return () => { socketRef.current = null; channel.disconnect() }
      }
      const tab = randomId()
      let alive = true
      let busy = false
      const status = async () => {
        if (busy) return
        busy = true
        try {
          const response = await fetch('/api/presence', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, tab, playing: stateRef.current }) })
          if (!response.ok) throw new Error('Presence unavailable')
          const data = await response.json()
          if (alive) { setCount(data.listeners); setOnline(data.online) }
        } catch { if (alive) { setCount(null); setOnline(null) } }
        finally { busy = false }
      }
      socketRef.current = { connected: true, emit: status }
      status()
      const interval = setInterval(status, 30000)
      const leave = () => navigator.sendBeacon('/api/presence', new Blob([JSON.stringify({ session, tab, playing: false, leave: true })], { type: 'application/json' }))
      addEventListener('pagehide', leave)
      addEventListener('pageshow', status)
      return () => {
        alive = false
        socketRef.current = null
        clearInterval(interval)
        removeEventListener('pagehide', leave)
        removeEventListener('pageshow', status)
        leave()
      }
    }
    const socket = io({ auth: { session } })
    socketRef.current = socket
    const status = () => { if (socket.connected) socket.emit('presence', stateRef.current) }
    const disconnected = () => { setCount(null); setOnline(null) }
    socket.on('connect', status)
    socket.on('listeners', setCount).on('online', setOnline)
    socket.on('disconnect', disconnected)
    const interval = setInterval(status, 15000)
    const handleHide = () => socket.emit('presence', false)
    addEventListener('pagehide', handleHide)
    addEventListener('pageshow', status)
    return () => {
      removeEventListener('pagehide', handleHide); removeEventListener('pageshow', status)
      clearInterval(interval)
      socket.off('connect', status).off('listeners', setCount).off('online', setOnline).off('disconnect', disconnected)
      socket.disconnect()
    }
  }, [])
  useEffect(() => { if (socketRef.current?.connected) socketRef.current.emit('presence', playing) }, [playing])
  return { count, online }
}

const isLocalRadio = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const previewWithoutVideo = isLocalRadio
  && new URLSearchParams(location.search).get('preview') === 'no-video'

function App() {
  const [stationId, setStationId] = useStored('station', linkedStation?.id || linkedSong?.station || stored('station', 'classics'))
  const [selection, setSelection] = useStored('selection', linkedSong?.id || stored('selection', null))
  const [active, setActive] = useState(false)
  const [panel, setPanel] = useState(linkedLetter ? 'letters' : null)
  const [sharedLetter, setSharedLetter] = useState(linkedLetter)
  const [favorites, setFavorites] = useStored('favorites', [])
  const [sent, setSent] = useStored('sent', [])
  const [draft, setDraft] = useState({ note: '', country: '', shareable: false })
  const [saved, setSaved] = useStored('letters', [])
  const [snow, setSnow] = useStored('snow', true)
  const [lowMotion, setLowMotion] = useStored('low-motion', false)
  const [systemMotion, setSystemMotion] = useState(snowfallSetting)
  const reduced = lowMotion || systemMotion
  const [volume, setVolume] = useStored('volume', 55)
  const [muted, setMuted] = useStored('muted', false)
  const [repeat, setRepeat] = useStored('repeat', 'all')
  const [shuffle, setShuffle] = useStored('shuffle', false)
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement))
  const [ambientSettings, setAmbientSettings] = useStored('ambient', { fire: .48, wind: .2 })
  const [ambientDefault, setAmbientDefault] = useStored('ambient-enabled', true)
  const [ambient, setAmbient] = useState(ambientDefault)
  const engine = useRef(null)
  const [season, setSeason] = useState(() => seasonalMessage(new Date()))
  const [windowLit, setWindowLit] = useState(false)
  const previousOnline = useRef(null)
  const [notice, setNotice] = useState('')
  const [spark, setSpark] = useState(false)
  const [cat, setCat] = useState(false)
  const station = stations.find(item => item.id === stationId) || stations[0]

  const items = useMemo(() => stationTracks(tracks, station.id), [station.id])
  const firstForOrder = useRef(selection)
  const recentTracks = useRef([])
  const queue = useMemo(() => orderTracks(items, shuffle ? firstForOrder.current : items[0]?.id, shuffle, recentTracks.current), [items, shuffle])
  const song = queue.find(item => item.id === selection) || queue[0]
  const videoMounted = !previewWithoutVideo
  const radio = useRadio({ mounted: videoMounted, active, queue, selection: song?.id, onSelection: setSelection, volume, muted, repeat })
  const { count, online } = useListeners(radio.playing)
  useEffect(() => {
    if (radio.playing && song?.id) {
      recentTracks.current = [song.id, ...recentTracks.current.filter(id => id !== song.id)].slice(0, 10)
    }
  }, [radio.playing, song?.id])

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const change = event => setSystemMotion(event.matches)
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    query.addEventListener('change', change)
    document.addEventListener('fullscreenchange', onFullscreen)
    const timer = setInterval(() => setSeason(seasonalMessage(new Date())), 10000)
    return () => { query.removeEventListener('change', change); document.removeEventListener('fullscreenchange', onFullscreen); clearInterval(timer) }
  }, [])
  useEffect(() => {
    const previous = previousOnline.current
    previousOnline.current = online
    if (previous !== null && online > previous) setWindowLit(true)
  }, [online])
  useEffect(() => {
    if (!windowLit) return
    const timer = setTimeout(() => setWindowLit(false), 6000)
    return () => clearTimeout(timer)
  }, [windowLit])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4300)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!spark && !cat) return
    const timer = setTimeout(() => { setSpark(false); setCat(false) }, 1000)
    return () => clearTimeout(timer)
  }, [spark, cat])
  useEffect(() => { engine.current?.update(ambientSettings) }, [ambientSettings])
  function beginAmbience() {
    try {
      engine.current ??= createAmbience(ambientSettings)
      engine.current.resume()
    } catch (error) {
      setAmbient(false)
      setNotice(error.message)
    }
  }

  useEffect(() => {
    if (!ambient) return
    beginAmbience()
    const unlock = () => engine.current?.resume()
    window.addEventListener('click', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('click', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      engine.current?.stop()
      engine.current = null
    }
  }, [ambient])

  function stopAmbient() {
    engine.current?.stop()
    engine.current = null
    setAmbient(false)
  }
  useEffect(() => { if (radio.playing) stopAmbient() }, [radio.playing])
  function start() {
    stopAmbient()
    setActive(true)
    radio.play()
  }
  function toggleMusic() {
    if (!active) start()
    else { stopAmbient(); radio.toggle() }
  }
  function toggleAmbient() {
    setAmbientDefault(!ambient)
    if (ambient) return stopAmbient()
    radio.pause()
    setAmbient(true)
    beginAmbience()
  }
  function tune(id, close = true) {
    const next = stationTracks(tracks, id)
    firstForOrder.current = next[0]?.id
    setStationId(id)
    setSelection(next[0]?.id || null)
    if (close) setPanel(null)
  }
  function pick(track) {
    stopAmbient()
    if (queue.some(item => item.id === track.id) && active) radio.choose(track.id)
    else {
      if (!items.some(item => item.id === track.id)) setStationId(track.station)
      firstForOrder.current = track.id
      setSelection(track.id)
      start()
    }
    setPanel(null)
  }
  function saveSong(id) {
    if (id) setFavorites(values => values.includes(id) ? values.filter(value => value !== id) : [...values, id])
  }
  function saveLetter(letter) {
    setSaved(values => values.some(value => value.id === letter.id) ? values.filter(value => value.id !== letter.id) : [...values, letter])
  }
  function toggleFullscreen() {
    const result = document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.()
    if (!result) setNotice('Fullscreen is unavailable on this device.')
    else result.catch(() => setNotice('Fullscreen is unavailable on this device.'))
  }
  useEffect(() => {
    function shortcuts(event) {
      if (panel || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, select, button, a, [contenteditable]')) return
      if (event.code === 'Space') { event.preventDefault(); toggleMusic() }
      if (event.code === 'ArrowLeft') { event.preventDefault(); radio.step(-1) }
      if (event.code === 'ArrowRight') { event.preventDefault(); radio.step(1) }
      if (event.key.toLowerCase() === 'm') setMuted(value => !value)
    }
    addEventListener('keydown', shortcuts)
    return () => removeEventListener('keydown', shortcuts)
  })
  function clearData() {
    try { for (const key of Object.keys(localStorage)) if (key.startsWith('december.')) localStorage.removeItem(key) } catch { }
    location.assign(location.pathname)
  }

  const listProps = { selected: song?.id, choose: pick, favorites, save: saveSong }
  const panelTitle = { letters: 'Christmas Letters', favorites: 'Keepsakes', sound: 'Sound & Snow', stations: 'Find a station', playlist: 'On the record', share: 'Share December', about: 'About this little radio' }
  return <main className={`experience ${active ? 'entered' : ''} ${reduced ? 'low-motion' : ''}`}>
    <div className="town" aria-hidden="true" /><div className="town-shade" aria-hidden="true" />
    <div className="village-glow" aria-hidden="true" />
    {windowLit && <div className="window-light" aria-hidden="true" />}
    <div className="chimney-smoke" aria-hidden="true"><i /><i /><i /></div>
    <div className="night-stars" aria-hidden="true"><i /><i /><i /><i /><b className="shooting-star" /></div>
    <Snow enabled={snow} density={.85} reduced={reduced} />
    <header className="topbar">
      <div className="presence">
        <div className="presence-line">
          <span className={online === null ? 'status-dot connecting' : 'status-dot'} />
          {online === null ? 'Connecting…' : online.toLocaleString() + ' online'}
        </div>
        <span className="listener-text">{count ? count.toLocaleString() + ' listening' : 'Christmas Radio'}</span>
      </div>
      <nav className="toolbar" aria-label="Experience settings">
        <IconButton icon={Snowflake} label={snow ? 'Turn snowfall off' : 'Turn snowfall on'} active={snow} aria-pressed={snow} onClick={() => setSnow(value => !value)} />
        <IconButton icon={Heart} label="Keepsakes" onClick={() => setPanel('favorites')} />
        <IconButton icon={Wind} label={ambient ? 'Turn ambience off' : 'Turn ambience on'} active={ambient} aria-pressed={ambient} onClick={toggleAmbient} />
        <span className="toolbar-divider" />
        <IconButton className="desktop-icon" icon={fullscreen ? Minimize : Expand} label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen} />
        <IconButton icon={Share2} label="Share December" onClick={() => setPanel('share')} />
        <a className="icon-button" href="https://x.com/sufiyan_404" target="_blank" rel="noopener noreferrer" title="Follow @sufiyan_404 on X" aria-label="Follow @sufiyan_404 on X">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M18.9 2H22l-7.6 8.7L23.3 22h-7L10.8 15l-6.1 7H1.5l7.8-8.9L.8 2H8l5 6.5L18.9 2Zm-1.5 18h2L6.9 3.9H4.7L17.4 20Z" fillRule="evenodd"/>
          </svg>
        </a>
        <IconButton icon={CircleHelp} label="About" onClick={() => setPanel('about')} />
      </nav>
    </header>
    <button className="scene-hotspot mailbox-hotspot" title="Christmas Letters" aria-label="Open the illustrated mailbox" onClick={() => setPanel('letters')}><Mail /></button>
    <button className={`scene-hotspot tree-hotspot ${spark ? 'spark' : ''}`} aria-label="Make the Christmas tree sparkle" onClick={() => setSpark(true)}><Sparkles /></button>
    <button className={`scene-hotspot cat-hotspot ${cat ? 'spark' : ''}`} aria-label="Say hello to the sleeping cat" onClick={() => { setCat(true); setNotice('The cat opens one eye, then goes back to sleep.') }}><Heart /></button>
    <section className="intro" aria-labelledby="wordmark">
      <div className="ornament" aria-hidden="true"><span /><Snowflake size={19} strokeWidth={1.1} /><span /></div>
      <h1 id="wordmark">December<span className="title-comma">,</span> <em>Again</em></h1>
      <p className="tagline">For everyone who misses how Christmas used to feel.</p>
      <p className="countdown"><span>✧</span>{season}<span>✧</span></p>
      {!active && <div className="welcome">
        <button className="enter-button" onClick={start}>
          <Play size={15} fill="currentColor" />Play Christmas Radio
        </button>
      </div>}
      <button className="letter-invite" onClick={() => {
        setSharedLetter(null)
        setPanel('letters')
      }}>
        <Mail size={17} strokeWidth={1.6} />Write a letter to a stranger
      </button>
    </section>
    <section className="radio-area" aria-label="Christmas radio player">
      {videoMounted && <div className={radio.blocked ? 'video-cabinet' : 'video-cabinet video-mini'}><div className="video-screen" ref={radio.host} /></div>}
      {videoMounted && radio.message ? (
        <div className="video-message" role="status">
          <span>{radio.message}</span>
          {(!radio.ready || radio.message.includes('lost its signal')) && <button onClick={radio.retry}>Reconnect</button>}
        </div>
      ) : <div className="notice" role="status">{notice}</div>}
      <div className="radio-console">
        <div className="radio-face">
          <button className="radio-caption" aria-label={`Change station: ${station.name}`} title="Change station" onClick={() => setPanel('stations')}><i /><span>{station.fm ? `${station.fm} FM` : 'ALL STATIONS'}</span><span className="caption-line" /><AudioLines size={15} className={radio.playing ? 'signal-playing' : ''} /></button>
          <div className="track-info">
            <span className={`vinyl ${radio.playing ? 'spinning' : ''}`} aria-hidden="true">
              <span className="vinyl-disc">
                {song?.thumbnail && <img className="vinyl-label" src={song.thumbnail} alt="" onError={event => { event.currentTarget.hidden = true }} />}
              </span>
            </span>
            <div className="track-copy"><p className="track-title">{song?.title || 'A quiet frequency'}</p><p className="track-artist">{song?.artist || station.name}</p></div>
            <IconButton icon={Heart} label={favorites.includes(song?.id) ? 'Remove favorite' : 'Favorite this song'} active={favorites.includes(song?.id)} onClick={() => saveSong(song?.id)} disabled={!song} />
          </div>
          <div className="timeline">
            <span>{timeLabel(radio.clock.time)}</span><input type="range" aria-label="Playback position" min="0" max={radio.clock.duration || 1} step=".25" value={Math.min(radio.clock.time, radio.clock.duration) || 0} onChange={event => radio.seek(Number(event.target.value))} disabled={!radio.clock.duration} style={{ '--progress': `${radio.clock.duration ? 100 * radio.clock.time / radio.clock.duration : 0}%` }} /><span>{timeLabel(radio.clock.duration || song?.duration)}</span>
          </div>
          <div className="transport">
            <IconButton icon={Shuffle} label={shuffle ? 'Turn shuffle off' : 'Shuffle'} active={shuffle} aria-pressed={shuffle} onClick={() => { firstForOrder.current = song?.id; setShuffle(value => !value) }} />
            <IconButton icon={SkipBack} label="Previous song" onClick={() => radio.step(-1)} disabled={!radio.ready} />
            <IconButton className="play-control" icon={radio.playing ? Pause : Play} label={radio.playing ? 'Pause music' : 'Play music'} onClick={toggleMusic} disabled={active && !radio.ready} />
            <IconButton icon={SkipForward} label="Next song" onClick={() => radio.step(1)} disabled={!radio.ready} />
            <IconButton icon={repeat === 'one' ? Repeat1 : Repeat2} label={`Repeat ${repeat}. Click to change`} active={repeat !== 'off'} onClick={() => setRepeat(value => value === 'all' ? 'one' : value === 'one' ? 'off' : 'all')} />
          </div>
        </div>
        <div className="console-side">
          <IconButton icon={Disc3} label="Browse playlist" onClick={() => setPanel('playlist')} />
          <div className="speaker" aria-hidden="true" />
          <IconButton icon={muted || volume === 0 ? VolumeX : Volume2} label={muted ? 'Unmute' : 'Mute'} active={muted} onClick={() => setMuted(value => !value)} />
          <input className="volume-slider" type="range" title="Volume" aria-label="Volume" min="0" max="100" value={volume} onChange={event => { setVolume(Number(event.target.value)); setMuted(false) }} />
        </div>
      </div>
    </section>
    {panel && <Panel key={panel} name={panel} title={panelTitle[panel]} close={() => setPanel(null)} paper={panel === 'letters'} reduced={reduced}>
      {panel === 'stations' && <StationPanel station={station} tune={tune} />}
      {panel === 'playlist' && <Playlist songs={queue} {...listProps} />}
      {panel === 'letters' && <LetterPanel sent={sent} setSent={setSent} draft={draft} setDraft={setDraft} session={session} saved={saved} save={saveLetter} sharedId={sharedLetter} />}
      {panel === 'favorites' && <><h3>Songs I Love</h3><TrackList songs={favorites.map(id => trackById.get(id)).filter(Boolean)} {...listProps} empty="Tap the heart on a song to keep it here." /><h3>Letters I Keep</h3><SavedLetters saved={saved} save={saveLetter} /></>}
      {panel === 'sound' && <SoundPanel {...{ snow, setSnow, reduced, setReduced: setLowMotion, ambient, toggleAmbient, settings: ambientSettings, setSettings: setAmbientSettings }} />}
      {panel === 'share' && <SharePanel song={song} station={station} />}
      {panel === 'about' && <><About clear={clearData} /><button className="text-button" onClick={() => setPanel('sound')}>Sound and motion settings</button></>}
    </Panel>}
  </main>
}

createRoot(document.getElementById('root')).render(<App />)
