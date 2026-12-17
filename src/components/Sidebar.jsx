import { useMemo, useState } from 'react'
import Avatar from './Avatar'
import { supabase } from '../lib/supabase'
import { titleOf, timeLabel } from '../lib/util'

function preview(c, me) {
  if (!c.last_body) return 'Belum ada pesan'
  if (c.last_sender === me) return 'Kamu: ' + c.last_body
  if (c.is_group) {
    const s = (c.members || []).find((m) => m.id === c.last_sender)
    const first = (s?.name || s?.email || s?.phone || '').split(' ')[0]
    return first ? `${first}: ${c.last_body}` : c.last_body
  }
  return c.last_body
}

export default function Sidebar({ convs, me, email, activeId, loading, onSelect, onNew }) {
  const [q, setQ] = useState('')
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
          <button onClick={() => supabase.auth.signOut()} title={email} className="text-sm text-ink/60 hover:text-ink px-3 py-2">
            Keluar
          </button>
        </div>
      </header>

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
            <p>Belum ada percakapan. Mulai dengan memasukkan email temanmu, atau buat grup.</p>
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
              <Avatar name={title} seed={c.id} />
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
  )
}
