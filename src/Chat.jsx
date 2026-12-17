import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Sidebar from './components/Sidebar'
import ChatWindow from './components/ChatWindow'
import NewChat from './components/NewChat'
import ProfileEdit from './components/ProfileEdit'
import CallOverlay from './components/CallOverlay'
import { useCalls } from './lib/useCalls'

export default function Chat({ session }) {
  const me = session.user.id
  const [convs, setConvs] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [showNew, setShowNew] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [profile, setProfile] = useState(null)
  const [loadErr, setLoadErr] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState(() => new URLSearchParams(window.location.search).get('c'))

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_conversations')
    if (error) setLoadErr(error.message)
    else { setLoadErr(''); setConvs(data || []) }
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.from('profiles').select('username,display_name,bio,avatar_path').eq('id', me).single().then(({ data }) => data && setProfile(data))
  }, [me])

  // Ketuk notifikasi: buka percakapan terkait.
  useEffect(() => {
    const onMsg = (e) => { if (e.data?.type === 'open-conversation') setOpenId(e.data.id) }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [])
  useEffect(() => {
    if (openId && convs.some((c) => c.id === openId)) {
      setActiveId(openId); setOpenId(null)
      if (window.location.search) window.history.replaceState(null, '', '/')
    }
  }, [openId, convs])

  useEffect(() => {
    refresh()
    const ch = supabase
      .channel('shell-' + me)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => refresh())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversation_members' }, () => refresh())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [me, refresh])

  const active = convs.find((c) => c.id === activeId)
  const [callsVersion, setCallsVersion] = useState(0)
  const calls = useCalls(me, convs, () => setCallsVersion((v) => v + 1))
  const avatarOf = (id) => {
    const c = convs.find((x) => !x.is_group && (x.members || []).some((m) => m.id === id))
    return c?.members.find((x) => x.id === id)?.avatar || null
  }
  const nameOf = (id) => {
    const c = convs.find((x) => !x.is_group && (x.members || []).some((m) => m.id === id))
    const m = c && c.members.find((x) => x.id === id)
    return (m && (m.name || m.username)) || 'Kontak'
  }

  async function created(id) {
    setShowNew(false)
    await refresh()
    setActiveId(id)
  }

  return (
    <div className="flex app-h overflow-hidden">
      <aside className={`${active ? 'hidden md:flex' : 'flex'} w-full md:w-[360px] shrink-0 flex-col bg-white border-r border-line`}>
        <Sidebar
          convs={convs}
          me={me}
          profile={profile}
          onProfile={() => setShowProfile(true)}
          onCall={(c, v) => calls.startCall(c, v).catch((e) => { setNotice(e.message); setTimeout(() => setNotice(''), 6000) })}
          inCall={!!calls.call}
          callsVersion={callsVersion}
          activeId={activeId}
          loading={loading}
          onSelect={setActiveId}
          onNew={() => setShowNew(true)}
        />
      </aside>

      <main className={`${active ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col`}>
        {active ? (
          <ChatWindow
            key={active.id}
            conv={active}
            me={me}
            onBack={() => setActiveId(null)}
            onChanged={refresh}
            onLeft={() => { setActiveId(null); refresh() }}
            onCall={calls.startCall}
            inCall={!!calls.call}
          />
        ) : (
          <div className="flex-1 grid place-items-center px-8 text-center text-ink/60">
            <p className="max-w-xs">Pilih percakapan di sebelah kiri, atau mulai chat baru dengan username temanmu.</p>
          </div>
        )}
      </main>

      {loadErr && (
        <div role="alert" className="fixed inset-x-3 top-3 z-40 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 shadow">
          <b>Daftar chat gagal dimuat.</b> Pesan dari database: <code className="break-words">{loadErr}</code>
        </div>
      )}
      {notice && (
        <div role="alert" className="fixed inset-x-3 top-3 z-40 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 shadow">{notice}</div>
      )}
      <CallOverlay calls={calls} nameOf={nameOf} avatarOf={avatarOf} />
      {showProfile && (
        <ProfileEdit me={me} profile={profile} contact={session.user.email || session.user.phone} onClose={() => setShowProfile(false)}
          onSaved={(p) => { setProfile(p); setShowProfile(false); refresh() }} />
      )}
      {showNew && <NewChat onClose={() => setShowNew(false)} onCreated={created} />}
    </div>
  )
}
