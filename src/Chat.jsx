import { useCallback, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Sidebar from './components/Sidebar'
import ChatWindow from './components/ChatWindow'
import NewChat from './components/NewChat'

export default function Chat({ session }) {
  const me = session.user.id
  const [convs, setConvs] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [showNew, setShowNew] = useState(false)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_conversations')
    if (!error) setConvs(data || [])
    setLoading(false)
  }, [])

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

  async function created(id) {
    setShowNew(false)
    await refresh()
    setActiveId(id)
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className={`${active ? 'hidden md:flex' : 'flex'} w-full md:w-[360px] shrink-0 flex-col bg-white border-r border-line`}>
        <Sidebar
          convs={convs}
          me={me}
          email={session.user.email || session.user.phone}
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
          />
        ) : (
          <div className="flex-1 grid place-items-center px-8 text-center text-ink/60">
            <p className="max-w-xs">Pilih percakapan di sebelah kiri, atau mulai chat baru dengan email temanmu.</p>
          </div>
        )}
      </main>

      {showNew && <NewChat onClose={() => setShowNew(false)} onCreated={created} />}
    </div>
  )
}
