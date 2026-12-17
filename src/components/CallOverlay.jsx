import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar'

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

function Btn({ label, onClick, tone = 'dark', active, children }) {
  const cls =
    tone === 'red' ? 'bg-red-600 text-white'
    : tone === 'green' ? 'bg-emerald-600 text-white'
    : active ? 'bg-white text-ink' : 'bg-white/15 text-white'
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={active}
      className={`grid h-16 w-16 place-items-center rounded-full ${cls}`}>
      {children}
    </button>
  )
}

const icon = (d) => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const PHONE = 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z'
const MIC = 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3'
const CAM = 'M23 7l-7 5 7 5zM1 5h15v14H1z'
const FLIP = 'M20 7h-3l-2-3H9L7 7H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zM9 14a3 3 0 0 1 5-2.2M15 14a3 3 0 0 1-5 2.2M14 10v2h-2M10 18v-2h2'

export default function CallOverlay({ calls, nameOf, avatarOf }) {
  const { call, local, remote, muted, camOff, facing, canFlip, flipCamera, accept, decline, hangup, toggleMute, toggleCam } = calls
  const [flipErr, setFlipErr] = useState('')
  const rv = useRef(null)
  const lv = useRef(null)
  const [secs, setSecs] = useState(0)

  useEffect(() => { if (rv.current) rv.current.srcObject = remote }, [remote, call?.status])
  useEffect(() => { if (lv.current) lv.current.srcObject = local }, [local, call?.status])
  useEffect(() => {
    if (call?.status !== 'active') { setSecs(0); return }
    const t = setInterval(() => setSecs(Math.floor((Date.now() - call.since) / 1000)), 1000)
    return () => clearInterval(t)
  }, [call?.status, call?.since])

  if (!call) return null
  const name = nameOf(call.peerId)
  const showVideo = call.video && call.status === 'active'
  const status =
    call.status === 'incoming' ? (call.video ? 'Panggilan video masuk' : 'Panggilan suara masuk')
    : call.status === 'ringing' ? 'Memanggil…'
    : call.status === 'connecting' ? 'Menyambungkan…'
    : call.status === 'active' ? mmss(secs)
    : call.note

  return (
    <div role="dialog" aria-label="Panggilan" className="fixed inset-0 z-50 flex flex-col items-center bg-ink text-white">
      {/* Elemen ini juga memutar suara lawan bicara pada panggilan suara. */}
      <video ref={rv} autoPlay playsInline className={showVideo ? 'absolute inset-0 h-full w-full object-cover' : 'hidden'} />
      {showVideo && local && (
        <video ref={lv} autoPlay playsInline muted
          className={`absolute right-3 z-10 h-36 w-24 rounded-xl border border-white/30 object-cover ${camOff ? 'opacity-30' : ''} ${facing === 'user' ? '[transform:scaleX(-1)]' : ''}`}
          style={{ top: 'max(env(safe-area-inset-top), 0.75rem)' }} />
      )}

      <div className={`relative z-10 mt-[max(env(safe-area-inset-top),3rem)] flex flex-col items-center gap-3 ${showVideo ? 'rounded-2xl bg-ink/50 px-5 py-3' : 'mt-24'}`}>
        {!showVideo && <Avatar name={name} seed={call.peerId} size={112} photo={avatarOf?.(call.peerId)} />}
        <div className="text-2xl font-semibold">{name}</div>
        <div role="status" className="text-white/80">{flipErr || status}</div>
      </div>

      <div className="relative z-10 mt-auto flex items-center gap-6 pb-[max(env(safe-area-inset-bottom),2.5rem)]">
        {call.status === 'incoming' ? (
          <>
            <Btn label="Tolak" tone="red" onClick={decline}><span className="rotate-[135deg]">{icon(PHONE)}</span></Btn>
            <Btn label="Terima" tone="green" onClick={accept}>{icon(call.video ? CAM : PHONE)}</Btn>
          </>
        ) : call.status === 'ended' ? null : (
          <>
            <Btn label={muted ? 'Aktifkan mikrofon' : 'Bisukan mikrofon'} active={muted} onClick={toggleMute}>{icon(MIC)}</Btn>
            {call.video && <Btn label={camOff ? 'Nyalakan kamera' : 'Matikan kamera'} active={camOff} onClick={toggleCam}>{icon(CAM)}</Btn>}
            {call.video && canFlip && (
              <Btn label={facing === 'user' ? 'Pakai kamera belakang' : 'Pakai kamera depan'} onClick={() => { setFlipErr(''); flipCamera().catch((e) => setFlipErr(e.message)) }}>{icon(FLIP)}</Btn>
            )}
            <Btn label="Akhiri panggilan" tone="red" onClick={hangup}><span className="rotate-[135deg]">{icon(PHONE)}</span></Btn>
          </>
        )}
      </div>
    </div>
  )
}
