import { useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { squareJpeg, uploadAvatar, removeAvatar } from '../lib/avatar'
import Avatar from './Avatar'
import { NotifSettings } from './NotifSettings'

const field = 'w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-sea focus:ring-2 focus:ring-sea/20'
export const cleanUsername = (v = '') => v.toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '').slice(0, 20)

export default function ProfileEdit({ me, profile, contact, onClose, onSaved }) {
  const [username, setUsername] = useState(profile?.username || '')
  const [name, setName] = useState(profile?.display_name || '')
  const [bio, setBio] = useState(profile?.bio || '')
  const [photo, setPhoto] = useState(profile?.avatar_path || null)   // path yang akan disimpan
  const [newBlob, setNewBlob] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const file = useRef(null)

  async function pick(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setErr('')
    try {
      const blob = await squareJpeg(f)
      if (preview) URL.revokeObjectURL(preview)
      setNewBlob(blob); setPreview(URL.createObjectURL(blob))
    } catch (x) { setErr(x.message) }
  }

  function dropPhoto() {
    if (preview) URL.revokeObjectURL(preview)
    setNewBlob(null); setPreview(null); setPhoto(null)
  }

  async function save(e) {
    e.preventDefault()
    setErr('')
    if (username.length < 3) { setErr('Username minimal 3 karakter.'); return }
    if (!name.trim()) { setErr('Nama tidak boleh kosong.'); return }
    setBusy(true)
    let path = photo
    let uploaded = null
    try {
      if (newBlob) { uploaded = await uploadAvatar(me, newBlob); path = uploaded }
    } catch {
      setBusy(false); setErr('Foto gagal diunggah. Periksa koneksi lalu coba lagi.'); return
    }
    const { error } = await supabase
      .from('profiles')
      .update({ username, display_name: name.trim(), bio: bio.trim() || null, avatar_path: path })
      .eq('id', me)
    if (error) {
      if (uploaded) removeAvatar(uploaded)
      setBusy(false)
      setErr(error.code === '23505' ? `Username @${username} sudah dipakai orang lain.` : 'Gagal menyimpan. Periksa koneksi lalu coba lagi.')
      return
    }
    if (profile?.avatar_path && profile.avatar_path !== path) removeAvatar(profile.avatar_path)
    setBusy(false)
    onSaved({ username, display_name: name.trim(), bio: bio.trim() || null, avatar_path: path })
  }

  const hasPhoto = !!(preview || photo)

  return (
    <div className="fixed inset-0 z-20 bg-ink/40 grid items-end md:place-items-center" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()}
        className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Profil saya</h2>
          <button type="button" onClick={onClose} className="text-ink/60 px-2 py-1 min-h-11">Tutup</button>
        </div>

        <div className="flex items-center gap-4">
          {preview
            ? <img src={preview} alt="Foto profil baru" className="h-24 w-24 rounded-full object-cover" />
            : <Avatar name={name || username} seed={me} size={96} photo={photo} />}
          <div className="flex flex-col items-start">
            <button type="button" onClick={() => file.current?.click()} className="min-h-11 font-semibold text-sea">
              {hasPhoto ? 'Ganti foto' : 'Tambah foto'}
            </button>
            {hasPhoto && <button type="button" onClick={dropPhoto} className="min-h-11 text-sm text-red-700">Hapus foto</button>}
          </div>
          <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
        </div>

        <label className="block text-sm font-semibold">Nama tampilan
          <input className={field + ' mt-1 font-normal'} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>

        <label className="block text-sm font-semibold">Username
          <input className={field + ' mt-1 font-normal'} value={username} onChange={(e) => setUsername(cleanUsername(e.target.value))}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby="uname-hint" />
        </label>
        <p id="uname-hint" className="text-xs text-ink/60 -mt-1">3–20 karakter: huruf kecil, angka, atau _. Teman memakai username ini untuk memulai chat denganmu. Tidak boleh sama dengan orang lain.</p>

        <label className="block text-sm font-semibold">Info
          <textarea className={field + ' mt-1 font-normal resize-none'} rows={2} maxLength={140} value={bio}
            onChange={(e) => setBio(e.target.value)} placeholder="Contoh: Sibuk, hubungi lewat chat" />
        </label>
        <p className="text-xs text-ink/60 -mt-2 text-right">{bio.length}/140</p>

        {contact && (
          <div className="rounded-xl bg-mist px-4 py-3 text-sm">
            <div className="text-xs text-ink/60">Akun masuk (hanya terlihat olehmu)</div>
            <div className="break-all">{contact}</div>
          </div>
        )}

        <NotifSettings />

        {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-sea hover:bg-sea-dark disabled:opacity-60 text-white font-semibold py-3">
          {busy ? 'Menyimpan…' : 'Simpan'}
        </button>
      </form>
    </div>
  )
}
