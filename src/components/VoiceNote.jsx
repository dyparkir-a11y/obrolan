import { useEffect, useRef, useState } from 'react'
import { signedUrl } from '../lib/attach'

const mmss = (s = 0) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function VoiceNote({ m, mine }) {
  const audio = useRef(null)
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const total = m.attachment_duration || 0

  useEffect(() => {
    let on = true
    signedUrl(m.attachment_path).then((u) => on && setUrl(u)).catch(() => on && setFailed(true))
    return () => { on = false }
  }, [m.attachment_path])

  async function toggle() {
    const a = audio.current
    if (!a) return
    try {
      a.muted = false
      a.volume = 1
      if (a.paused) await a.play()
      else a.pause()
    } catch {
      setFailed(true)
    }
  }

  const pct = total ? Math.min(100, (pos / total) * 100) : 0

  return (
    <div className="flex w-[230px] max-w-full items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={!url}
        aria-label={playing ? 'Jeda pesan suara' : 'Putar pesan suara'}
        className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${mine ? 'bg-white text-sea' : 'bg-sea text-white'} disabled:opacity-50`}
      >
        {playing ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div className={`h-1.5 overflow-hidden rounded-full ${mine ? 'bg-white/30' : 'bg-line'}`}>
          <div className={`h-full ${mine ? 'bg-white' : 'bg-sea'}`} style={{ width: pct + '%' }} />
        </div>
        <div className={`mt-1 text-xs ${mine ? 'text-white/80' : 'text-ink/60'}`}>
          {failed ? 'Tidak bisa diputar. Cek volume media HP.' : playing || pos ? `${mmss(pos)} / ${mmss(total)}` : mmss(total)}
        </div>
      </div>
      {url && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setPos(0) }}
          onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}
