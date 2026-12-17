import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { sendPush } from '../lib/push'
import Avatar from './Avatar'
import GroupInfo from './GroupInfo'
import EmojiPicker from './EmojiPicker'
import Attachment from './Attachment'
import Lightbox from './Lightbox'
import { startRecording, voiceSupported, MAX_SECONDS } from '../lib/voice'
import { BUCKET, prepare, upload, isImage, isVideo, sizeLabel, MAX_FILES } from '../lib/attach'
import { titleOf, contactOf, peerOf, clock, dayLabel, sameDay, colorFor } from '../lib/util'

const COLS = 'id,sender_id,body,created_at,attachment_path,attachment_name,attachment_type,attachment_size,attachment_duration,edited_at,deleted_at'

export default function ChatWindow({ conv, me, onBack, onChanged, onLeft, onCall, inCall }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState(false)
  const [emoji, setEmoji] = useState(false)
  const [menu, setMenu] = useState(false)
  const [pending, setPending] = useState([]) // { id, name, type, size, blob, preview }
  const [sending, setSending] = useState(false)
  const [zoom, setZoom] = useState(null)
  const [drag, setDrag] = useState(false)
  const [menuFor, setMenuFor] = useState(null)
  const [confirmDel, setConfirmDel] = useState(null)
  const [editing, setEditing] = useState(null)   // { id, text }
  const [busyId, setBusyId] = useState(null)
  const [rec, setRec] = useState(null)   // { ctl, secs }
  const [lvl, setLvl] = useState(0)
  const galeri = useRef(null)
  const kamera = useRef(null)
  const rekam = useRef(null)
  const dokumen = useRef(null)
  const bottom = useRef(null)
  const input = useRef(null)

  const title = titleOf(conv, me)
  const names = Object.fromEntries((conv.members || []).map((m) => [m.id, m.name || m.username]))
  const subtitle = conv.is_group
    ? (conv.members || []).map((m) => (m.id === me ? 'Kamu' : (m.name || m.username || '').split(' ')[0])).join(', ')
    : peerOf(conv, me) && contactOf(peerOf(conv, me)) + (peerOf(conv, me).bio ? ' · ' + peerOf(conv, me).bio : '')

  const markRead = () => supabase.rpc('mark_read', { p_conversation: conv.id }).then(() => onChanged())

  useEffect(() => {
    let alive = true
    supabase
      .from('messages')
      .select(COLS)
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false })
      .limit(200)
      .then(({ data }) => {
        if (!alive) return
        setMessages((data || []).reverse())
        markRead()
      })

    const ch = supabase
      .channel('msgs-' + conv.id)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conv.id}` },
        ({ new: m }) => {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))
          if (m.sender_id !== me) markRead()
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conv.id}` },
        ({ new: m }) => {
          setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)))
          onChanged()
        }
      )
      .subscribe()

    return () => { alive = false; supabase.removeChannel(ch) }
  }, [conv.id])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages])

  useEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 128) + 'px'
  }, [text])

  async function addFiles(list) {
    const files = Array.from(list || [])
    if (!files.length) return
    setError(''); setMenu(false); setEmoji(false)
    const room = MAX_FILES - pending.length
    if (files.length > room) setError(`Maksimal ${MAX_FILES} berkas sekali kirim.`)
    const added = []
    for (const f of files.slice(0, Math.max(room, 0))) {
      try {
        const p = await prepare(f)
        added.push({ ...p, id: crypto.randomUUID(), preview: isImage(p.type) || isVideo(p.type) ? URL.createObjectURL(p.blob) : null })
      } catch (e) {
        setError(`${f.name}: ${e.message}`)
      }
    }
    if (added.length) setPending((prev) => [...prev, ...added])
  }

  function dropPending(id) {
    setPending((prev) => {
      prev.filter((p) => p.id === id).forEach((p) => p.preview && URL.revokeObjectURL(p.preview))
      return prev.filter((p) => p.id !== id)
    })
  }

  function clearPending() {
    pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview))
    setPending([])
  }

  const add = (m) => setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))

  useEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 128) + 'px'
  }, [text])

  async function send() {
    if (sending) return
    const body = text.trim()
    if (!body && !pending.length) return
    setError(''); setEmoji(false); setMenu(false); setSending(true)

    if (!pending.length) {
      setText('')
      const { data, error } = await supabase
        .from('messages')
        .insert({ conversation_id: conv.id, sender_id: me, body })
        .select(COLS)
        .single()
      setSending(false)
      if (error) { setText(body); setError('Pesan belum terkirim. Periksa koneksi lalu coba lagi.'); return }
      add(data)
      sendPush({ conversation_id: conv.id, kind: 'message', preview: body })
      return
    }

    // Keterangan menempel pada berkas pertama; berkas yang sudah terkirim dihapus dari antrean.
    const queue = [...pending]
    let caption = body
    for (const item of queue) {
      try {
        const path = await upload(conv.id, item)
        const { data, error } = await supabase
          .from('messages')
          .insert({
            conversation_id: conv.id, sender_id: me, body: caption,
            attachment_path: path, attachment_name: item.name,
            attachment_type: item.type, attachment_size: item.size,
          })
          .select(COLS)
          .single()
        if (error) throw error
        add(data)
        sendPush({ conversation_id: conv.id, kind: 'message', preview: caption || (isImage(item.type) ? '📷 Foto' : isVideo(item.type) ? '🎬 Video' : '📄 ' + item.name) })
        caption = ''
        setText('')
        dropPending(item.id)
      } catch {
        setError(`"${item.name}" belum terkirim. Periksa koneksi lalu tekan Kirim lagi.`)
        break
      }
    }
    setSending(false)
  }

  const patch = (id, p) => setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, ...p } : x)))

  async function saveEdit() {
    const { id, text: t } = editing
    const m = messages.find((x) => x.id === id)
    const body = t.trim()
    if (!m || body === (m.body || '')) { setEditing(null); return }
    if (!body && !m.attachment_path) { setError('Pesan tidak boleh kosong. Gunakan Hapus untuk menghapusnya.'); return }
    setBusyId(id); setError('')
    const { error } = await supabase.rpc('edit_message', { p_id: id, p_body: body })
    setBusyId(null)
    if (error) { setError('Pesan belum bisa diubah. Periksa koneksi lalu coba lagi.'); return }
    patch(id, { body, edited_at: new Date().toISOString() })
    setEditing(null)
    onChanged()
  }

  async function removeMsg(id) {
    setBusyId(id); setError(''); setConfirmDel(null); setMenuFor(null)
    const { data: path, error } = await supabase.rpc('delete_message', { p_id: id })
    setBusyId(null)
    if (error) { setError('Pesan belum bisa dihapus. Periksa koneksi lalu coba lagi.'); return }
    patch(id, { body: '', deleted_at: new Date().toISOString(), attachment_path: null, attachment_name: null, attachment_type: null, attachment_size: null })
    if (path) await supabase.storage.from(BUCKET).remove([path])
    onChanged()
  }

  useEffect(() => {
    if (!rec) return
    const t = setInterval(() => setRec((r) => (r ? { ...r, secs: r.secs + 1 } : r)), 1000)
    return () => clearInterval(t)
  }, [!!rec])

  useEffect(() => { if (rec && rec.secs >= MAX_SECONDS) sendVoice() }, [rec?.secs])
  useEffect(() => {
    if (!rec) { setLvl(0); return }
    const t = setInterval(() => setLvl(Math.min(1, rec.ctl.level() * 8)), 100)
    return () => clearInterval(t)
  }, [!!rec])
  const recRef = useRef(null)
  recRef.current = rec
  useEffect(() => () => recRef.current?.ctl.cancel(), [])

  async function startVoice() {
    setError(''); setMenu(false); setEmoji(false)
    try {
      const ctl = await startRecording()
      setRec({ ctl, secs: 0 })
    } catch (e) {
      setError(e.message)
    }
  }

  function cancelVoice() { rec?.ctl.cancel(); setRec(null) }

  async function sendVoice() {
    const cur = rec
    if (!cur || sending) return
    setSending(true); setRec(null)
    try {
      const v = await cur.ctl.stop()
      if (v.peak < 0.004 || v.size < 1500) {
        setError('Tidak ada suara yang terekam. Periksa mikrofon: izin browser, headset Bluetooth, atau mikrofon yang tertutup. Lalu rekam lagi.')
        setSending(false)
        return
      }
      if (v.size > 10 * 1024 * 1024) throw new Error('big')
      const path = await upload(conv.id, v)
      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conv.id, sender_id: me, body: '',
          attachment_path: path, attachment_name: v.name, attachment_type: v.type,
          attachment_size: v.size, attachment_duration: v.seconds,
        })
        .select(COLS)
        .single()
      if (error) throw error
      add(data)
      sendPush({ conversation_id: conv.id, kind: 'message', preview: '🎤 Pesan suara' })
    } catch {
      setError('Pesan suara belum terkirim. Periksa koneksi lalu rekam lagi.')
    }
    setSending(false)
  }

  async function dial(video) {
    setError('')
    try { await onCall(conv, video) } catch (e) { setError(e.message) }
  }

  function onPaste(e) {
    const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
    if (files.length) { e.preventDefault(); addFiles(files) }
  }

  function onDrop(e) {
    e.preventDefault(); setDrag(false)
    addFiles(e.dataTransfer?.files)
  }

  function onKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false) }} onDrop={onDrop}>
      <header className="flex items-center gap-2 bg-white border-b border-line px-3 pt-[min(max(env(safe-area-inset-top),0.5rem),2.5rem)] pb-2 sm:gap-3">
        <button onClick={onBack} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-sea hover:bg-mist md:hidden -ml-2" aria-label="Kembali">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button
          onClick={() => conv.is_group && setInfo(true)}
          className={`flex min-w-0 flex-1 items-center gap-3 text-left ${conv.is_group ? '' : 'cursor-default'}`}
        >
          <Avatar name={title} seed={conv.id} size={40} photo={peerOf(conv, me)?.avatar} />
          <div className="min-w-0">
            <div className="font-semibold truncate">{title}</div>
            <div className="text-xs text-ink/60 truncate">{subtitle}</div>
          </div>
        </button>
        {!conv.is_group && onCall && (
          <div className="flex shrink-0 items-center">
            {[['Telepon suara', false, 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z'],
              ['Telepon video', true, 'M23 7l-7 5 7 5zM1 5h15v14H1z']].map(([label, video, d]) => (
              <button key={label} type="button" onClick={() => dial(video)} disabled={inCall} aria-label={label}
                className="grid h-11 w-11 place-items-center rounded-full text-sea disabled:opacity-40">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-3 md:px-6 py-4 space-y-1">
        {messages.length === 0 && (
          <p className="text-center text-sm text-ink/50 mt-10">Belum ada pesan. Kirim pesan pertama.</p>
        )}
        {messages.map((m, i) => {
          const mine = m.sender_id === me
          const prev = messages[i - 1]
          const newDay = !prev || !sameDay(prev.created_at, m.created_at)
          const newRun = newDay || prev.sender_id !== m.sender_id
          return (
            <div key={m.id}>
              {newDay && (
                <div className="flex justify-center my-3">
                  <span className="text-xs text-ink/60 bg-white rounded-full px-3 py-1 border border-line">{dayLabel(m.created_at)}</span>
                </div>
              )}
              <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${newRun ? 'mt-2' : ''}`}>
                <div className={`group flex items-start gap-1 max-w-[85%] md:max-w-[70%] ${mine ? 'flex-row-reverse' : ''}`}>
                  <div className={`min-w-0 rounded-2xl px-3.5 py-2 ${m.deleted_at ? 'italic ' : ''}${mine ? 'bg-sea text-white rounded-br-md' : 'bg-white border border-line rounded-bl-md'} ${busyId === m.id ? 'opacity-60' : ''}`}>
                    {conv.is_group && !mine && newRun && (
                      <div className="text-xs font-semibold mb-0.5 not-italic" style={{ color: colorFor(m.sender_id) }}>{names[m.sender_id] || 'Anggota'}</div>
                    )}
                    {m.deleted_at ? (
                      <span className={mine ? 'text-white/80' : 'text-ink/60'}>{mine ? 'Kamu menghapus pesan ini' : 'Pesan ini telah dihapus'}</span>
                    ) : editing?.id === m.id ? (
                      <div className="w-[min(70vw,360px)] not-italic">
                        <textarea
                          autoFocus
                          rows={3}
                          value={editing.text}
                          onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditing(null)
                            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit() }
                          }}
                          aria-label="Ubah pesan"
                          className="w-full resize-none rounded-lg bg-white px-3 py-2 text-ink outline-none"
                        />
                        <div className="mt-2 flex justify-end gap-2">
                          <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-full px-4 text-sm font-semibold text-white/90">Batal</button>
                          <button type="button" onClick={saveEdit} disabled={busyId === m.id} className="min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-sea">Simpan</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {m.attachment_path && (
                          <div className={m.body ? 'mb-1.5' : ''}>
                            <Attachment m={m} mine={mine} onOpen={setZoom} />
                          </div>
                        )}
                        {m.body && <span className="whitespace-pre-wrap break-words">{m.body}</span>}
                        <span className={`ml-2 text-[11px] align-bottom ${mine ? 'text-white/70' : 'text-ink/50'}`}>
                          {m.edited_at ? 'diedit · ' : ''}{clock(m.created_at)}
                        </span>
                      </>
                    )}
                  </div>
                  {mine && !m.deleted_at && editing?.id !== m.id && (
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => { setMenuFor(menuFor === m.id ? null : m.id); setConfirmDel(null) }}
                        aria-label="Opsi pesan"
                        aria-expanded={menuFor === m.id}
                        className="grid h-11 w-8 place-items-center rounded-full text-ink/50 hover:text-sea md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
                      </button>
                      {menuFor === m.id && (
                        <div role="menu" className="fixed inset-x-3 bottom-3 z-30 rounded-xl border border-line bg-white p-1 text-ink shadow-xl md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-10 md:w-52 md:shadow-lg">
                          {confirmDel === m.id ? (
                            <div className="p-2">
                              <p className="mb-2 text-sm">Hapus untuk semua orang di chat ini?</p>
                              <div className="flex gap-2">
                                <button type="button" onClick={() => setConfirmDel(null)} className="min-h-11 flex-1 rounded-lg bg-mist text-sm font-semibold">Batal</button>
                                <button type="button" onClick={() => removeMsg(m.id)} className="min-h-11 flex-1 rounded-lg bg-red-600 text-sm font-semibold text-white">Hapus</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button type="button" role="menuitem"
                                onClick={() => { setEditing({ id: m.id, text: m.body || '' }); setMenuFor(null) }}
                                className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-mist">Ubah pesan</button>
                              <button type="button" role="menuitem"
                                onClick={() => setConfirmDel(m.id)}
                                className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm text-red-700 hover:bg-red-50">Hapus untuk semua</button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })}
        <div ref={bottom} />
      </div>

      {error && <p role="alert" className="px-4 py-2 text-sm text-red-700 bg-red-50">{error}</p>}
      {drag && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-sea/10 border-2 border-dashed border-sea text-sea font-semibold">
          Lepaskan untuk mengirim foto, video, atau PDF
        </div>
      )}
      {pending.length > 0 && (
        <div className="bg-white border-t border-line px-3 pt-3">
          <div className="flex gap-2 overflow-x-auto pb-2">
            {pending.map((p) => (
              <div key={p.id} className="relative shrink-0">
                {p.preview && isVideo(p.type) ? (
                  <div className="relative h-20 w-20 overflow-hidden rounded-xl bg-black">
                    <video src={p.preview + '#t=0.1'} muted playsInline preload="metadata" aria-label={p.name} className="h-full w-full object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[11px] text-white">{sizeLabel(p.size)}</span>
                  </div>
                ) : p.preview ? (
                  <img src={p.preview} alt={p.name} className="h-20 w-20 rounded-xl object-cover bg-mist" />
                ) : (
                  <div className="grid h-20 w-28 place-items-center rounded-xl bg-mist px-2 text-center">
                    <span className="text-xs font-bold text-sea">PDF</span>
                    <span className="w-full truncate text-xs">{p.name}</span>
                    <span className="text-[11px] text-ink/60">{sizeLabel(p.size)}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => dropPending(p.id)}
                  disabled={sending}
                  aria-label={`Hapus ${p.name}`}
                  className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-ink text-white text-sm"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pb-2 text-xs text-ink/60">
            <span>{pending.length} berkas · tulis keterangan di bawah (opsional)</span>
            <button type="button" onClick={clearPending} disabled={sending} className="min-h-11 px-2 font-semibold text-sea">Batal</button>
          </div>
        </div>
      )}
      {menu && (
        <div className="bg-white border-t border-line px-3 py-3 grid grid-cols-4 gap-2" role="menu">
          {[
            ['Galeri', 'Pilih foto atau video dari galeri', () => galeri.current?.click(), 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M9 9.5h.01'],
            ['Foto', 'Buka kamera dan ambil foto', () => kamera.current?.click(), 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
            ['Video', 'Buka kamera dan rekam video', () => rekam.current?.click(), 'M23 7l-7 5 7 5zM1 5h15v14H1z'],
            ['PDF', 'Kirim dokumen PDF', () => dokumen.current?.click(), 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6'],
          ].map(([label, aria, fn, d]) => (
            <button key={label} type="button" role="menuitem" aria-label={aria} onClick={fn}
              className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl bg-mist text-sm font-semibold text-ink hover:bg-sea-soft">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sea" aria-hidden="true"><path d={d} /></svg>
              {label}
            </button>
          ))}
        </div>
      )}
      <input ref={galeri} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={rekam} type="file" accept="video/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={dokumen} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      {emoji && <EmojiPicker onPick={(e) => { setText((v) => v + e); input.current?.focus() }} />}
      {rec ? (
        <div className="bg-white border-t border-line px-3 pt-2 pb-[min(max(env(safe-area-inset-bottom),0.5rem),1.5rem)] flex items-center gap-3">
          <button type="button" onClick={cancelVoice} className="min-h-11 rounded-full px-4 font-semibold text-red-700">Batal</button>
          <div className="flex flex-1 items-center justify-center gap-2" role="status" aria-live="off">
            <span className="h-3 w-3 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
            <span className="h-2 w-16 overflow-hidden rounded-full bg-line" aria-hidden="true"><span className="block h-full bg-sea transition-[width] duration-100" style={{ width: Math.round(lvl * 100) + '%' }} /></span>
            <span className="font-semibold tabular-nums">{Math.floor(rec.secs / 60)}:{String(rec.secs % 60).padStart(2, '0')}</span>
            <span className="text-sm text-ink/60">Merekam…</span>
          </div>
          <button type="button" onClick={sendVoice} className="rounded-full bg-sea hover:bg-sea-dark text-white font-semibold px-5 py-2.5">Kirim</button>
        </div>
      ) : (
      <div className="bg-white border-t border-line px-3 pt-2 pb-[min(max(env(safe-area-inset-bottom),0.5rem),1.5rem)] flex items-end gap-2">
        <button
          type="button"
          onClick={() => { setMenu((v) => !v); setEmoji(false) }}
          aria-label="Lampirkan foto, video, atau PDF"
          aria-expanded={menu}
          className={`shrink-0 h-11 w-11 grid place-items-center rounded-full text-sea ${menu ? 'bg-sea-soft' : ''}`}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.8-8.8a3.7 3.7 0 0 1 5.2 5.2l-8.8 8.8a1.8 1.8 0 0 1-2.6-2.6l8-8" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => { setEmoji((v) => !v); setMenu(false) }}
          aria-label="Emoji"
          aria-pressed={emoji}
          className={`shrink-0 h-11 w-11 grid place-items-center rounded-full text-sea ${emoji ? 'bg-sea-soft' : ''}`}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
          </svg>
        </button>
        <textarea
          ref={input}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder={pending.length ? 'Tambah keterangan' : 'Tulis pesan'}
          className="min-h-11 max-h-32 min-w-0 flex-1 resize-none rounded-2xl bg-mist px-4 py-2.5 leading-snug outline-none focus:ring-2 focus:ring-sea/40"
        />
        {!text.trim() && !pending.length && voiceSupported() ? (
          <button
            type="button"
            onClick={startVoice}
            disabled={sending}
            aria-label="Rekam pesan suara"
            className="shrink-0 h-11 w-11 grid place-items-center rounded-full bg-sea hover:bg-sea-dark text-white disabled:opacity-40"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" /></svg>
          </button>
        ) : (
          <button
            onClick={send}
            disabled={sending || (!text.trim() && !pending.length)}
            aria-label="Kirim"
            className="grid h-11 shrink-0 place-items-center rounded-full bg-sea px-3 font-semibold text-white hover:bg-sea-dark disabled:opacity-40 sm:px-5"
          >
            {sending ? '…' : (<>
              <svg className="sm:hidden" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" /></svg>
              <span className="hidden sm:inline">Kirim</span>
            </>)}
          </button>
        )}
      </div>
      )}

      {zoom && <Lightbox url={zoom} onClose={() => setZoom(null)} />}
      {info && <GroupInfo conv={conv} me={me} onClose={() => setInfo(false)} onChanged={onChanged} onLeft={onLeft} />}
    </div>
  )
}
