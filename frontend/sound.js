export const ambientOptions = [
  ['fire','Fireplace'],['wind','Winter wind'],['vinyl','Vinyl crackle'],
  ['bells','Distant bells'],['rain','Light rain'],['cafe','Café murmur'],
]

export function createAmbience(preferences) {
  const Context = window.AudioContext || window.webkitAudioContext
  if (!Context) throw new Error('Ambient sounds are unavailable in this browser.')
  const context = new Context()
  const nodes = new Map()
  const master = context.createGain()
  master.gain.value = .43
  master.connect(context.destination)

  for (const [name] of ambientOptions) {
    const gain = context.createGain()
    gain.gain.value = (preferences[name] || 0) * .25
    gain.connect(master)
    nodes.set(name,gain)
    if (name === 'bells') continue
    const source = context.createBufferSource()
    const length = context.sampleRate * 4
    const buffer = context.createBuffer(1,length,context.sampleRate)
    const samples = buffer.getChannelData(0)
    let smooth = 0
    for (let i=0;i<length;i++) {
      const white = Math.random()*2-1
      smooth = (smooth+.035*white)/1.035
      if (name === 'vinyl') samples[i] = white*.04 + (Math.random()>.9995 ? white*.8 : 0)
      else if (name === 'fire') samples[i] = smooth*.6 + (Math.random()>.997 ? white*.8 : 0)
      else samples[i] = name === 'rain' ? white*.28 : smooth * (name === 'wind' ? 2.1 : 1.2)
    }
    source.buffer = buffer
    source.loop = true
    const filter = context.createBiquadFilter()
    filter.type = name === 'cafe' ? 'bandpass' : 'lowpass'
    filter.frequency.value = {fire:750,wind:240,vinyl:4500,rain:2000,cafe:450}[name]
    source.connect(filter).connect(gain)
    source.start()
  }
  const timer = setInterval(() => {
    if (nodes.get('bells').gain.value < .001) return
    for (const [frequency, amplitude] of [[659,.23],[1327,.075],[1732,.035]]) {
      const tone = context.createOscillator()
      const envelope = context.createGain()
      const now = context.currentTime
      tone.frequency.value = frequency
      envelope.gain.setValueAtTime(.001,now)
      envelope.gain.linearRampToValueAtTime(amplitude,now+.07)
      envelope.gain.exponentialRampToValueAtTime(.001,now+1.9)
      tone.connect(envelope).connect(nodes.get('bells'))
      tone.start()
      tone.stop(now+2)
    }
  },9500)
  return {
    resume() { if (context.state !== 'running' && context.state !== 'closed') context.resume().catch(() => {}) },
    update(settings) {
      for (const [name,gain] of nodes) gain.gain.setTargetAtTime((settings[name] || 0)*.25,context.currentTime,.13)
    },
    stop() { clearInterval(timer); context.close().catch(() => {}) },
  }
}
