import { useEffect, useRef } from 'react'

export function snowfallSetting() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function Snow({ enabled, density, reduced }) {
  const canvas = useRef(null)
  useEffect(() => {
    if (!enabled || reduced || !density) return
    const element = canvas.current
    const context = element.getContext('2d')
    if (!context) return
    let width, height, flakes, frame, last = 0
    const interval=matchMedia('(pointer:coarse)').matches ? 1000/30 : 1000/60
    function resize() {
      const scale = Math.min(devicePixelRatio, element.clientWidth>1600 ? 1.25 : 1.5)
      width = element.clientWidth
      height = element.clientHeight
      element.width = width * scale
      element.height = height * scale
      context.setTransform(scale,0,0,scale,0,0)
      const count = Math.round(Math.min(200, width / 6.8) * density)
      flakes = Array.from({length:count}, (_, index) => ({
        x:Math.random()*width, y:Math.random()*height,
        radius:.7+Math.random()*(index % 4 ? 1.2 : 2.25),
        drift:Math.random()*6+3, phase:Math.random()*6.28, alpha:.22+Math.random()*.54,
      }))
    }
    function draw(now) {
      if (last && now-last < interval-1) {
        frame=requestAnimationFrame(draw)
        return
      }
      const dt = Math.min(now - (last || now), 65) / 1000
      last = now
      context.clearRect(0,0,width,height)
      for (const flake of flakes) {
        flake.y += (12 + flake.radius * 13) * dt
        flake.x += (flake.drift + Math.sin(now / 1300 + flake.phase)*8) * dt
        if (flake.y > height + 5) { flake.y = -5; flake.x = Math.random()*width }
        if (flake.x > width + 5) flake.x = -5
        const warm = Math.hypot(flake.x/width-.23, flake.y/height-.62) < .15
        context.fillStyle = warm ? `rgba(255,214,160,${flake.alpha})` : `rgba(240,245,251,${flake.alpha})`
        context.beginPath()
        context.arc(flake.x, flake.y, flake.radius, 0, 2*Math.PI)
        context.fill()
      }
      frame = requestAnimationFrame(draw)
    }
    function visibility() {
      cancelAnimationFrame(frame)
      last = 0
      if (!document.hidden) frame = requestAnimationFrame(draw)
    }
    resize()
    visibility()
    addEventListener('resize',resize)
    document.addEventListener('visibilitychange',visibility)
    return () => { cancelAnimationFrame(frame); removeEventListener('resize',resize); document.removeEventListener('visibilitychange',visibility) }
  },[enabled,density,reduced])
  return enabled && !reduced && <canvas aria-hidden="true" className="snow" ref={canvas} />
}

export function seasonalMessage(now) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
  if (m === 11 && d === 25) return 'Merry Christmas, stranger.'
  if (m === 11 && d === 24) return 'It’s Christmas Eve, stranger.'
  if (m === 11 && d > 25) return `${32 - d} ${d === 31 ? 'day' : 'days'} until the new year`
  if (m !== 11) return 'For whenever you miss December.'
  const days = (Date.UTC(y,11,25) - Date.UTC(y,m,d))/86400000
  return `${days} days until Christmas`
}
