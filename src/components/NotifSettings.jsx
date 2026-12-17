import { usePush, pushConfigured } from '../lib/push'

// Bagian pengaturan notifikasi di halaman profil.
export function NotifSettings() {
  const { blocker, on, busy, err, enable, disable, perm } = usePush()
  if (!pushConfigured) return null
  return (
    <div className="rounded-xl bg-mist px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold">Notifikasi</div>
          <div className="text-xs text-ink/60">
            {blocker || (on ? 'Aktif: pesan dan panggilan masuk akan muncul walau aplikasi tertutup.' : perm === 'denied' ? 'Diblokir di pengaturan situs browser.' : 'Mati di perangkat ini.')}
          </div>
        </div>
        {!blocker && (
          <button type="button" disabled={busy} onClick={on ? disable : enable}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold disabled:opacity-60 ${on ? 'bg-white text-ink/80 border border-line' : 'bg-sea text-white'}`}>
            {busy ? '…' : on ? 'Matikan' : 'Aktifkan'}
          </button>
        )}
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-red-700">{err}</p>}
    </div>
  )
}

// Ajakan singkat di daftar chat, hanya muncul bila notifikasi bisa dan belum diminta.
export function NotifBanner() {
  const { blocker, on, busy, perm, enable } = usePush()
  const KEY = 'obrolan-notif-dismissed'
  let dismissed = false
  try { dismissed = !!localStorage.getItem(KEY) } catch { /* abaikan */ }
  if (!pushConfigured || blocker || on || perm !== 'default' || dismissed) return null
  return (
    <div role="region" aria-label="Notifikasi" className="mx-4 mb-3 flex items-center gap-3 rounded-2xl bg-sea-soft px-4 py-3 text-sm">
      <p className="min-w-0 flex-1 font-medium">Aktifkan notifikasi agar pesan dan telepon tidak terlewat.</p>
      <button type="button" disabled={busy} onClick={enable} className="min-h-11 shrink-0 rounded-full bg-sea px-4 font-semibold text-white disabled:opacity-60">Aktifkan</button>
      <button type="button" aria-label="Tutup" onClick={() => { try { localStorage.setItem(KEY, '1') } catch { /* abaikan */ } location.reload() }}
        className="min-h-11 shrink-0 px-1 text-ink/60">✕</button>
    </div>
  )
}
