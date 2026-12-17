// Perekam pesan suara. Urutan format dipilih agar bisa diputar di iPhone maupun Android/PC.
const TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']

export const MAX_SECONDS = 300

export function voiceSupported() {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

const baseType = (t) => (t || '').split(';')[0] || 'audio/webm'
const extOf = (t) => (t === 'audio/mp4' ? 'm4a' : t === 'audio/ogg' ? 'ogg' : 'webm')

export async function startRecording() {
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
  } catch {
    throw new Error('Izin mikrofon ditolak. Aktifkan mikrofon untuk situs ini di pengaturan browser.')
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  const opts = { audioBitsPerSecond: 64000, ...(mimeType ? { mimeType } : {}) }
  const rec = new MediaRecorder(stream, opts)

  // Pengukur level suara: memastikan mikrofon benar-benar menangkap suara.
  let ac = null, analyser = null, peak = 0
  const buf = new Float32Array(1024)
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)()
    analyser = ac.createAnalyser()
    analyser.fftSize = 1024
    ac.createMediaStreamSource(stream).connect(analyser)
    ac.resume?.()
  } catch { ac = null; analyser = null }
  const level = () => {
    if (!analyser) return 0
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
    const rms = Math.sqrt(sum / buf.length)
    if (rms > peak) peak = rms
    return rms
  }
  const chunks = []
  const t0 = Date.now()
  rec.ondataavailable = (e) => e.data?.size && chunks.push(e.data)
  rec.start(250)

  const release = () => { stream.getTracks().forEach((t) => t.stop()); ac?.close?.().catch(() => {}) }

  return {
    level,
    // Hentikan dan ambil hasilnya.
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          release()
          const type = baseType(rec.mimeType || mimeType)
          const blob = new Blob(chunks, { type })
          const seconds = Math.max(1, Math.round((Date.now() - t0) / 1000))
          resolve({ blob, type, size: blob.size, seconds, peak, name: `suara-${Date.now()}.${extOf(type)}` })
        }
        if (rec.state !== 'inactive') rec.stop()
        else rec.onstop()
      }),
    // Batalkan tanpa menyimpan.
    cancel: () => {
      rec.onstop = null
      try { if (rec.state !== 'inactive') rec.stop() } catch {}
      release()
    },
  }
}
