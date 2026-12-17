import { useMemo, useState } from 'react'
import Avatar from './Avatar'
import CallHistory from './CallHistory'
import { supabase } from '../lib/supabase'
import { titleOf, timeLabel, peerOf } from '../lib/util'

function preview(c, me) {
  if (!c.last_body) return 'Belum ada pesan'
  if (c.last_sender === me) return 'Kamu: ' + c.last_body
  if (c.is_group) {
    const s = (c.members || []).find((m) => m.id === c.last_sender)
    const first = (s?.name || s?.username || '').split(' ')[0]
    return first ? `${first}: ${c.last_body}` : c.last_body
  }
  return c.last_body
}

export default function Sidebar({ convs, me, profile, activeId, loading, onSelect, onNew, onProfile, onCall, inCall, callsVersion }) {
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('chat')
  const list = useMemo(
    () => convs.filter((c) => titleOf(c, me).toLowerCase().includes(q.toLowerCase())),
    [convs, q, me]
  )

  return (
    <>
      <header className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-3">
        <h1 className="text-xl font-bold text-sea">Talk dy Talk</h1>
        <div className="flex items-center gap-1">
          <button
            onClick={onNew}
            className="rounded-full bg-sea text-white text-sm font-semibold px-4 py-2 hover:bg-sea-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea"
          >
            Chat baru
          </button>
          <button onClick={onProfile} className="flex min-h-11 items-center gap-2 rounded-full px-1.5 hover:bg-mist" aria-label="Profil saya">
            <Avatar name={profile?.display_name || profile?.username || '?'} seed={me} size={32} photo={profile?.avatar_path} />
            <span className="max-w-[80px] truncate text-sm font-semibold text-sea">{profile?.username ? '@' + profile.username : 'Profil'}</span>
          </button>
          <button onClick={() => supabase.auth.signOut()} className="text-sm text-ink/60 hover:text-ink px-2 py-2 min-h-11">
            Keluar
          </button>
        </div>
      </header>

      <div role="tablist" aria-label="Bagian" className="mx-4 mb-3 flex gap-1 rounded-full bg-mist p-1">
        {[['chat', 'Chat'], ['calls', 'Panggilan']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`min-h-11 flex-1 rounded-full text-sm font-semibold ${tab === id ? 'bg-white text-sea shadow-sm' : 'text-ink/70'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'calls' ? (
        <div className="flex-1 overflow-y-auto">
          <CallHistory convs={convs} me={me} version={callsVersion} inCall={inCall} onCall={onCall} />
        </div>
      ) : (
      <>
      <div className="px-4 pb-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari percakapan"
          className="w-full rounded-full bg-mist px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sea/40"
        />
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && <p className="px-4 py-6 text-sm text-ink/50">Memuat percakapan…</p>}
        {!loading && convs.length === 0 && (
          <div className="px-6 py-10 text-center text-sm text-ink/70">
            <p>Belum ada percakapan. Mulai dengan memasukkan username temanmu, atau buat grup.</p>
            <button onClick={onNew} className="mt-4 font-semibold text-sea hover:underline">Mulai chat</button>
          </div>
        )}
        {list.map((c) => {
          const title = titleOf(c, me)
          return (
            <button
              key={c.id}
              onClick={() => onSelect(c.id)}
              className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-mist ${c.id === activeId ? 'bg-sea-soft/60' : ''}`}
            >
              <Avatar name={title} seed={c.id} photo={peerOf(c, me)?.avatar} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{title}</span>
                  <span className={`shrink-0 text-xs ${c.unread > 0 ? 'text-sea font-semibold' : 'text-ink/50'}`}>{timeLabel(c.last_message_at)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="truncate text-sm text-ink/60">{preview(c, me)}</span>
                  {c.unread > 0 && (
                    <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-amber text-ink text-xs font-bold grid place-items-center">{c.unread}</span>
                  )}
                </div>
              </div>
            </button>
          )
        })}
      </div>
      </>
      )}
    </>
  )
}
