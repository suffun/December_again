import { useEffect, useRef, useState } from 'react'

export function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`december.${key}`)) ?? fallback }
  catch { return fallback }
}

export function useStored(key, initial) {
  const [value, setValue] = useState(() => stored(key, initial))
  useEffect(() => {
    try { localStorage.setItem(`december.${key}`, JSON.stringify(value)) } catch {}
  }, [key, value])
  return [value, setValue]
}

export function timeLabel(seconds) {
  const value = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
}

export function useRadio({ queue, selection, onSelection, volume, muted, repeat }) {
  const audioRef = useRef(null)
  const latest = useRef({ queue, selection, onSelection, repeat })
  const playIntent = useRef(false)
  const currentId = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [clock, setClock] = useState({ time: 0, duration: 0 })
  const [message, setMessage] = useState('')
  latest.current = { queue, selection, onSelection, repeat }

  function getAudio() {
    if (!audioRef.current) {
      const audio = new Audio()
      audio.preload = 'metadata'
      audioRef.current = audio
    }
    return audioRef.current
  }

  function currentSong() {
    const { queue: items, selection: id } = latest.current
    return items.find(song => song.id === id) || items[0] || null
  }

  function startAudio(audio) {
    const promise = audio.play()
    if (promise && typeof promise.catch === 'function') {
      promise.catch(error => {
        if (error?.name === 'AbortError') return
        setPlaying(false)
        setMessage('Press Play to start listening.')
      })
    }
  }

  function loadSong(song, autoplay) {
    const audio = getAudio()
    if (!song?.audio) {
      audio.pause()
      currentId.current = null
      setPlaying(false)
      setMessage('This station is quiet for now.')
      return
    }
    const targetSrc = new URL(song.audio, location.origin).href
    if (audio.src !== targetSrc) {
      audio.src = song.audio
      currentId.current = song.id
      setClock({ time: 0, duration: song.duration || 0 })
    }
    setMessage('')
    if (autoplay) startAudio(audio)
  }

  useEffect(() => {
    const audio = getAudio()
    const onPlay = () => {
      setPlaying(true)
      setMessage('')
    }
    const onPause = () => setPlaying(false)
    const onTime = () => {
      setClock({
        time: audio.currentTime || 0,
        duration: Number.isFinite(audio.duration) ? audio.duration : (currentSong()?.duration || 0),
      })
    }
    const onError = () => {
      setPlaying(false)
      setMessage('Unable to load this track. Try skipping to the next one.')
    }
    const onEnded = () => {
      const { queue: items, repeat: mode, onSelection: select } = latest.current
      if (!items.length) return
      if (mode === 'one') {
        audio.currentTime = 0
        startAudio(audio)
        return
      }
      const index = items.findIndex(song => song.id === currentId.current)
      const nextIndex = index + 1
      if (nextIndex < items.length) {
        playIntent.current = true
        select(items[nextIndex].id)
      } else if (mode === 'all') {
        playIntent.current = true
        select(items[0].id)
      } else {
        playIntent.current = false
        setPlaying(false)
      }
    }

    audio.addEventListener('play', onPlay)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('loadedmetadata', onTime)
    audio.addEventListener('error', onError)
    audio.addEventListener('ended', onEnded)
    return () => {
      audio.removeEventListener('play', onPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('loadedmetadata', onTime)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('ended', onEnded)
      audio.pause()
    }
  }, [])

  useEffect(() => {
    const audio = getAudio()
    audio.volume = Math.max(0, Math.min(1, volume / 100))
    audio.muted = Boolean(muted)
  }, [volume, muted])

  useEffect(() => {
    loadSong(currentSong(), playIntent.current)
  }, [queue, selection])

  function choose(id) {
    const song = queue.find(item => item.id === id)
    if (!song) return
    playIntent.current = true
    onSelection(id)
    loadSong(song, true)
  }

  function step(direction) {
    if (!queue.length) return
    const index = Math.max(0, queue.findIndex(song => song.id === (currentId.current || selection)))
    let nextIndex = index + direction
    if (repeat !== 'off') nextIndex = (nextIndex + queue.length) % queue.length
    if (nextIndex >= 0 && nextIndex < queue.length) {
      playIntent.current = true
      const song = queue[nextIndex]
      onSelection(song.id)
      loadSong(song, true)
    }
  }

  function pause() {
    playIntent.current = false
    audioRef.current?.pause()
  }

  function play() {
    playIntent.current = true
    loadSong(currentSong(), true)
  }

  function toggle() {
    if (playing) pause()
    else play()
  }

  function seek(value) {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = value
    setClock(prev => ({ ...prev, time: value }))
  }

  function retry() {
    playIntent.current = true
    const audio = getAudio()
    audio.load()
    loadSong(currentSong(), true)
  }

  return {
    playing,
    ready: queue.length > 0,
    clock,
    message,
    choose,
    play,
    toggle,
    pause,
    step,
    retry,
    seek,
  }
}
