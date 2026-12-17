import { useEffect, useState } from 'react'

const APK_URL = import.meta.env.VITE_APK_URL || 'https://github.com/dyparkir-a11y/obrolan/releases/download/apk-latest/talkdytalk.apk'
const KEY = 'obrolan-install-dismissed'

function read() { try { return localStorage.getItem(KEY) } catch { return null } }
function write() { try { localStorage.setItem(KEY, '1') } catch { /* abaikan */ } }

export default function InstallPrompt() {
  const [evt, setEvt] = useState(null)
  const [hidden, setHidden] = useState(!!read())

  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
  const android = /android/i.test(navigator.userAgent)
  const inApp = !!window.Capacitor?.isNativePlatform?.()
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

  if (standalone || inApp || hidden || (!evt && !ios && !android)) return null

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
        <p className="font-semibold">{android || ios ? 'Pasang Talk dy Talk di HP kamu' : 'Pasang Talk dy Talk di komputer'}</p>
        {android ? (
          <p className="text-white/70">Unduh APK, atau pasang langsung dari browser.</p>
        ) : evt ? (
          <p className="text-white/70">Buka langsung dari layar utama, tanpa browser.</p>
        ) : (
          <p className="text-white/70">
            Ketuk tombol Bagikan di Safari, lalu pilih <b>Tambahkan ke Layar Utama</b>.
          </p>
        )}
      </div>
      {android && (
        <a href={APK_URL} download className="shrink-0 rounded-full bg-white text-ink font-semibold text-sm px-4 py-2.5">
          Unduh APK
        </a>
      )}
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
