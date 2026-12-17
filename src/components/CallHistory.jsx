import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import Avatar from './Avatar'
import { timeLabel, titleOf, peerOf } from '../lib/util'

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

function describe(c, mine) {
  const dir = mine ? 'Keluar' : 'Masuk'
  switch (c.status) {
    case 'completed': return { text: `${dir} · ${mmss(c.duration)}`, bad: false }
    case 'declined': return { text: mine ? 'Keluar · Ditolak' : 'Masuk · Kamu menolak', bad: false }
    case 'failed': return { text: 'Gagal tersambung', bad: false }
    case 'cancelled':
    case 'missed': return mine ? { text: 'Keluar · Tidak dijawab', bad: false } : { text: 'Tidak terjawab', bad: true }
    default: return { text: dir, bad: false }
  }
}

const PHONE = 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z'
const CAM = 'M23 7l-7 5 7 5zM1 5h15v14H1z'

export default function CallHistory({ convs, me, version, inCall, onCall }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    supabase
      .from('calls')
      .select('id,conversation_id,caller_id,video,status,duration,started_at')
      .order('started_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setErr('Riwayat panggilan gagal dimuat. Pastikan migration_call_history.sql sudah dijalankan.')
        else { setErr(''); setRows(data || []) }
      })
    return () => { alive = false }
  }, [version])

  if (err) return <p role="alert" className="px-4 py-6 text-sm text-red-700">{err}</p>
  if (rows === null) return <p className="px-4 py-6 text-sm text-ink/50">Memuat riwayat…</p>

  const items = rows
    .map((c) => ({ c, conv: convs.find((x) => x.id === c.conversation_id) }))
    .filter((x) => x.conv)

  if (!items.length) {
    return <p className="px-6 py-10 text-center text-sm text-ink/70">Belum ada panggilan. Buka sebuah chat pribadi, lalu ketuk ikon telepon atau kamera.</p>
  }

  return (
    <ul>
      {items.map(({ c, conv }) => {
        const mine = c.caller_id === me
        const d = describe(c, mine)
        const title = titleOf(conv, me)
        return (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-line/60">
            <Avatar name={title} seed={conv.id} photo={peerOf(conv, me)?.avatar} />
            <div className="min-w-0 flex-1">
              <div className={`truncate font-semibold ${d.bad ? 'text-red-700' : ''}`}>{title}</div>
              <div className={`truncate text-sm ${d.bad ? 'text-red-700' : 'text-ink/60'}`}>
                {c.video ? 'Video' : 'Suara'} · {d.text} · {timeLabel(c.started_at)}
              </div>
            </div>
            {[['Telepon suara', false, PHONE], ['Telepon video', true, CAM]].map(([label, video, path]) => (
              <button key={label} type="button" disabled={inCall} aria-label={`${label} ke ${title}`}
                onClick={() => onCall(conv, video)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-sea hover:bg-mist disabled:opacity-40">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
              </button>
            ))}
          </li>
        )
      })}
    </ul>
  )
}
