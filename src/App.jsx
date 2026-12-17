import { useEffect, useState } from 'react'
import { supabase, configured } from './lib/supabase'
import Auth from './components/Auth'
import Chat from './Chat'
import InstallPrompt from './components/InstallPrompt'

export default function App() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return (
      <div className="app-min-h grid place-items-center px-6 text-center">
        <p className="max-w-sm text-ink/80">
          Konfigurasi belum lengkap. Isi <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_ANON_KEY</code> di <code>.env.local</code>, lalu jalankan ulang.
        </p>
      </div>
    )
  }
  if (session === undefined) return <div className="app-h grid place-items-center text-ink/50">Memuat…</div>
  return (
    <>
      {session ? <Chat session={session} /> : <Auth />}
      <InstallPrompt />
    </>
  )
}
