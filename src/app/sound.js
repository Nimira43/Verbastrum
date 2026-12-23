// Floppy drive sounds, synthesised with Web Audio - no sound files needed.
//   motor()  the low hum of a spinning disk
//   seek(n)  the head stepping across tracks: a run of dry clicks
//   clunk()  the drive door latch closing on a disk

let ctx = null
let master = null

function audio() {
  if (!ctx) {
    try {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0.35
      master.connect(ctx.destination)
    } catch {
      return null
    }
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

function noiseBuffer(ac, seconds) {
  const buf = ac.createBuffer(
    1,
    Math.ceil(ac.sampleRate * seconds),
    ac.sampleRate,
  )
  const data = buf.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buf
}

function burst(ac, when, { length, freq, q, gain }) {
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer(ac, length)
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = freq
  filter.Q.value = q
  const g = ac.createGain()
  g.gain.setValueAtTime(gain, when)
  g.gain.exponentialRampToValueAtTime(0.001, when + length)
  src.connect(filter).connect(g).connect(master)
  src.start(when)
}

export function seek(steps = 8) {
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime
  for (let i = 0; i < steps; i++) {
    burst(ac, t + i * 0.012, { length: 0.01, freq: 2400, q: 4, gain: 0.5 })
  }
}

export function clunk() {
  const ac = audio()
  if (!ac) return
  const t = ac.currentTime
  burst(ac, t, { length: 0.08, freq: 300, q: 1.5, gain: 0.9 })
  burst(ac, t + 0.05, { length: 0.04, freq: 1800, q: 3, gain: 0.4 })
}

// Returns a stop() function
export function motor() {
  const ac = audio()
  if (!ac) return () => {}
  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.value = 50
  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 180
  const g = ac.createGain()
  g.gain.value = 0
  g.gain.linearRampToValueAtTime(0.12, ac.currentTime + 0.3)
  osc.connect(filter).connect(g).connect(master)
  osc.start()
  return () => {
    g.gain.linearRampToValueAtTime(0, ac.currentTime + 0.25)
    osc.stop(ac.currentTime + 0.3)
  }
}

// A dot-matrix printer at work: a buzzing pass of the print head for
// each line, then a ratchet as the paper feeds. Returns when it's done.
export function printerRun(lines = 6) {
  const ac = audio()
  if (!ac) return Promise.resolve()
  let t = ac.currentTime + 0.05
  for (let l = 0; l < lines; l++) {
    const pass = 0.28 + Math.random() * 0.12
    for (let d = 0; d < pass; d += 0.006) {
      burst(ac, t + d, { length: 0.004, freq: 3200, q: 6, gain: 0.35 })
    }
    t += pass
    // Line feed: two quick ratchet clicks
    burst(ac, t + 0.02, { length: 0.02, freq: 900, q: 3, gain: 0.5 })
    burst(ac, t + 0.06, { length: 0.02, freq: 900, q: 3, gain: 0.5 })
    t += 0.12
  }
  const ms = (t - ac.currentTime) * 1000
  return new Promise((resolve) => setTimeout(resolve, ms))
}
