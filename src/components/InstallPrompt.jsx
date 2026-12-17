import { useEffect, useState } from 'react'

const KEY = 'obrolan-install-dismissed'

function read() { try { return localStorage.getItem(KEY) } catch { return null } }
function write() { try { localStorage.setItem(KEY, '1') } catch { /* abaikan */ } }

export default function InstallPrompt() {
  const [evt, setEvt] = useState(null)
  const [hidden, setHidden] = useState(!!read())

  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setEvt(e) }
    const onInstalled = () => setEvt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (standalone || hidden || (!evt && !ios)) return null

  function close() { write(); setHidden(true) }
  async function install() {
    if (!evt) return
    evt.prompt()
    await evt.userChoice
    setEvt(null)
  }

  return (
    <div
      role="region"
      aria-label="Pasang aplikasi"
      className="fixed inset-x-3 bottom-3 z-30 mx-auto max-w-md rounded-2xl bg-ink text-white p-4 shadow-lg flex items-center gap-3"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Pasang Talk dy Talk di HP kamu</p>
        {evt ? (
          <p className="text-white/70">Buka langsung dari layar utama, tanpa browser.</p>
        ) : (
          <p className="text-white/70">
            Ketuk tombol Bagikan di Safari, lalu pilih <b>Tambahkan ke Layar Utama</b>.
          </p>
        )}
      </div>
      {evt && (
        <button onClick={install} className="shrink-0 rounded-full bg-amber text-ink font-semibold text-sm px-4 py-2.5">
          Pasang
        </button>
      )}
      <button onClick={close} aria-label="Tutup" className="shrink-0 text-white/70 text-sm px-2 py-2.5">
        Nanti
      </button>
    </div>
  )
}
