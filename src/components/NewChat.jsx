import { useState } from 'react'
import { supabase } from '../lib/supabase'

const field = 'w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-sea focus:ring-2 focus:ring-sea/20'

export default function NewChat({ onClose, onCreated }) {
  const [tab, setTab] = useState('direct')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [emails, setEmails] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    const { data, error } =
      tab === 'direct'
        ? await supabase.rpc('create_direct_chat', { p_identifier: email })
        : await supabase.rpc('create_group', {
            p_name: name,
            p_identifiers: emails.split(/[\s,;]+/).filter(Boolean),
          })
    setBusy(false)
    if (error) { setErr(error.message); return }
    onCreated(data)
  }

  const tabBtn = (id, label) => (
    <button
      type="button"
      onClick={() => { setTab(id); setErr('') }}
      className={`flex-1 py-2 rounded-full text-sm font-semibold ${tab === id ? 'bg-sea text-white' : 'text-ink/70'}`}
    >
      {label}
    </button>
  )

  return (
    <div className="fixed inset-0 z-20 bg-ink/40 grid items-end md:place-items-center" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Percakapan baru</h2>
          <button type="button" onClick={onClose} className="text-ink/60 px-2 py-1">Tutup</button>
        </div>

        <div className="flex gap-1 bg-mist rounded-full p-1">
          {tabBtn('direct', 'Chat pribadi')}
          {tabBtn('group', 'Grup baru')}
        </div>

        {tab === 'direct' ? (
          <input className={field} type="text" required placeholder="Username teman, contoh @budi" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        ) : (
          <>
            <input className={field} required placeholder="Nama grup" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <textarea
              className={field + ' min-h-24'}
              placeholder="Username anggota, pisahkan dengan koma atau baris baru"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
            />
          </>
        )}

        {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</p>}

        <button disabled={busy} className="w-full rounded-xl bg-sea hover:bg-sea-dark disabled:opacity-60 text-white font-semibold py-3">
          {busy ? 'Membuat…' : tab === 'direct' ? 'Mulai chat' : 'Buat grup'}
        </button>
      </form>
    </div>
  )
}
