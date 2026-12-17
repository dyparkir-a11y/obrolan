import { useState } from 'react'
import { supabase } from '../lib/supabase'
import Avatar from './Avatar'

export default function GroupInfo({ conv, me, onClose, onChanged, onLeft }) {
  const [email, setEmail] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const isAdmin = (conv.members || []).some((m) => m.id === me && m.role === 'admin')

  async function add(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('add_group_member', { p_conversation: conv.id, p_identifier: email })
    setBusy(false)
    if (error) { setErr(error.message); return }
    setEmail('')
    onChanged()
  }

  async function leave() {
    if (!confirm('Keluar dari grup ini?')) return
    const { error } = await supabase.rpc('leave_group', { p_conversation: conv.id })
    if (error) { setErr(error.message); return }
    onLeft()
  }

  return (
    <div className="fixed inset-0 z-20 bg-ink/40 grid items-end md:place-items-center" onClick={onClose}>
      <div className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 max-h-[85dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold">{conv.name}</h2>
          <button onClick={onClose} className="text-ink/60 px-2 py-1">Tutup</button>
        </div>

        <p className="text-sm text-ink/60 mb-2">{conv.members.length} anggota</p>
        <ul className="space-y-1 mb-4">
          {conv.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-1.5">
              <Avatar name={m.name || m.username} seed={m.id} size={36} photo={m.avatar} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{m.name}{m.id === me && ' (kamu)'}</div>
                <div className="truncate text-xs text-ink/60">{m.username ? '@' + m.username : ''}{m.bio ? ' · ' + m.bio : ''}</div>
              </div>
              {m.role === 'admin' && <span className="text-xs text-sea font-semibold">Admin</span>}
            </li>
          ))}
        </ul>

        {isAdmin && (
          <form onSubmit={add} className="flex gap-2 mb-3">
            <input
              type="text" required value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="Username anggota baru, contoh @budi" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="flex-1 rounded-xl border border-line px-3 py-2.5 outline-none focus:border-sea"
            />
            <button disabled={busy} className="rounded-xl bg-sea text-white font-semibold px-4 disabled:opacity-60">Tambah</button>
          </form>
        )}
        {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mb-3">{err}</p>}

        <button onClick={leave} className="text-red-700 font-semibold text-sm">Keluar dari grup</button>
      </div>
    </div>
  )
}
