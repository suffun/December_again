import { useEffect, useRef, useState } from 'react'

let pendingAPI
function getAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (pendingAPI) return pendingAPI
  pendingAPI = new Promise((resolve,reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(fail,12000)
    function fail() {
      clearTimeout(timer)
      script.remove()
      reject(new Error('YouTube could not connect.'))
    }
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer)
      resolve(window.YT)
    }
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = fail
    document.head.append(script)
  }).catch(error => { pendingAPI = undefined; throw error })
  return pendingAPI
}

export function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`december.${key}`)) ?? fallback }
  catch { return fallback }
}

export function useStored(key, initial) {
  const [value,setValue] = useState(() => stored(key,initial))
  useEffect(() => {
    try { localStorage.setItem(`december.${key}`,JSON.stringify(value)) } catch {}
  }, [key,value])
  return [value,setValue]
}

export function timeLabel(seconds) {
  const value = Math.max(0,Math.floor(seconds || 0))
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2,'0')}`
}

export function useRadio({mounted = true, active, queue, selection, onSelection, volume, muted, repeat}) {
  const host = useRef(null)
  const player = useRef(null)
  const latest = useRef(null)
  const errors = useRef(0)
  const playIntent = useRef(Boolean(active))
  const currentId = useRef(null)
  const playlistSpan = useRef({start:0,end:0})
  const lastPlayingAt = useRef(0)
  const ignorePreviousEnd = useRef(false)
  const [ready,setReady] = useState(false)
  const [playing,setPlaying] = useState(false)
  const [blocked,setBlocked] = useState(false)
  const [clock,setClock] = useState({time:0,duration:0})
  const [message,setMessage] = useState('')
  const [attempt,retry] = useState(0)
  latest.current = {queue,selection,onSelection,volume,muted,repeat}

  function applyQueue(api,forcePlay,requestedIndex) {
    const {queue,selection} = latest.current
    if (!queue.length) {
      api.stopVideo()
      setMessage('This station is quiet for now.')
      return
    }
    const index = requestedIndex ?? Math.max(0,queue.findIndex(song => song.id === selection))
    const batchSize = 35
    const start = Math.floor(index/batchSize)*batchSize
    const playlist = queue.slice(start,start+batchSize).map(song => song.id)
    playlistSpan.current = {start,end:start+playlist.length}
    const position = index-start
    currentId.current = queue[index].id
    ignorePreviousEnd.current = false
    setClock({time:0,duration:0})
    if (forcePlay) api.loadPlaylist(playlist,position,0)
    else api.cuePlaylist(playlist,position,0)
    api.setLoop(false)
  }

  function jump(api,index) {
    const {start,end} = playlistSpan.current
    currentId.current = latest.current.queue[index].id
    if (index >= start && index < end) api.playVideoAt(index-start)
    else applyQueue(api,true,index)
  }

  function currentIndex(api) {
    const {start,end} = playlistSpan.current
    const position = api.getPlaylistIndex?.()
    if (Number.isInteger(position) && position >= 0 && start+position < end) return start+position
    return latest.current.queue.findIndex(song => song.id === currentId.current)
  }

  useEffect(() => {
    if (!mounted || !host.current) return
    let alive = true
    let api
    let timeout
    setReady(false)
    setPlaying(false)
    setBlocked(false)
    setMessage('')
    const mount = document.createElement('div')
    host.current.replaceChildren(mount)
    getAPI().then(YT => {
      if (!alive) return
      timeout = setTimeout(() => {if (alive) setMessage('YouTube is taking a little longer. Try reconnecting.')},14000)
      api = new YT.Player(mount,{
        width:'100%',height:'100%',
        playerVars:{playsinline:1,controls:1,rel:0,origin:location.origin},
        events:{
          onReady({target}) {
            if (!alive) return
            clearTimeout(timeout)
            player.current = target
            target.setVolume(latest.current.volume)
            if (latest.current.muted) target.mute()
            setReady(true)
            setMessage('')
          },
          onStateChange({target,data}) {
            if (!alive) return
            setPlaying(data === YT.PlayerState.PLAYING)
            if (data === YT.PlayerState.PLAYING) {
              lastPlayingAt.current = Date.now()
              const id = target.getVideoData()?.video_id
              if (latest.current.queue.some(song => song.id === id)) {
                currentId.current = id
                latest.current.onSelection(id)
              }
              ignorePreviousEnd.current = false
              setBlocked(false)
              setMessage('')
            }
            if (data === YT.PlayerState.ENDED && !ignorePreviousEnd.current && currentId.current) {
              const {queue,repeat} = latest.current
              const index = queue.findIndex(song => song.id === currentId.current)
              if (index < 0) return
              if (repeat === 'one') jump(target,index)
              else if (index === playlistSpan.current.end-1) {
                if (index+1 < queue.length) jump(target,index+1)
                else if (repeat === 'all') jump(target,0)
              }
            }
          },
          onAutoplayBlocked() {
            if (alive) {
              setPlaying(false)
              setMessage('Press Play on the radio to start listening.')
            }
          },
          onError({target}) {
            if (!alive) return
            setPlaying(false)
            const max = Math.min(latest.current.queue.length-1,5)
            if (errors.current++ >= max) {
              ignorePreviousEnd.current = true
              target.stopVideo()
              setMessage('This station lost its signal. Choose a track or try reconnecting.')
              return
            }
            setMessage('Looks like this record is scratched. Finding another one…')
            const index = currentIndex(target)
            jump(target,(index+1)%latest.current.queue.length)
          },
        },
      })
    }).catch(error => { if (alive) setMessage(error.message) })
    return () => {
      alive = false
      clearTimeout(timeout)
      player.current = null
      api?.destroy()
    }
  },[mounted,attempt])

  useEffect(() => {
    if (!ready || !player.current) return
    errors.current = 0
    applyQueue(player.current,playIntent.current)
  },[ready,queue])

  useEffect(() => {
    const api = player.current
    if (!ready || !api) return
    api.setVolume(volume)
    if (muted) api.mute()
    else api.unMute()
  }, [ready, volume, muted])

  useEffect(() => {
    if (!ready) return
    const timer = setInterval(() => {
      const api = player.current
      if (!api) return
      setClock({time:api.getCurrentTime() || 0,duration:api.getDuration() || 0})
      if (lastPlayingAt.current && Date.now()-lastPlayingAt.current > 5000 && api.getPlayerState() === 1) {
        errors.current = 0
        lastPlayingAt.current = 0
      }
    },350)
    return () => clearInterval(timer)
  },[ready])

  function choose(id) {
    const index = queue.findIndex(song => song.id === id)
    if (index < 0) return
    onSelection(id)
    errors.current = 0
    ignorePreviousEnd.current = false
    playIntent.current = true
    if (player.current) jump(player.current,index)
  }

  function step(direction) {
    errors.current = 0
    playIntent.current = true
    const api = player.current
    if (!api || !queue.length) return
    let index = currentIndex(api)+direction
    if (repeat !== 'off') index = (index+queue.length)%queue.length
    if (index >= 0 && index < queue.length) jump(api,index)
  }

  function pause() {
    playIntent.current = false
    player.current?.pauseVideo()
  }

  function play() {
    playIntent.current = true
    errors.current = 0
    if (ready && player.current) player.current.playVideo()
  }

  function toggle() {
    if (playing) pause()
    else play()
  }

  return {host, playing, ready, blocked, clock, message, choose, play, toggle, pause, step,
    retry:() => {errors.current=0;playIntent.current=true;setBlocked(false);retry(value => value+1)},
    seek:value => player.current?.seekTo(value,true)}
}
