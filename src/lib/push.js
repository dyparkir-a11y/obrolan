import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

// Notifikasi (Web Push). Kunci publik VAPID diisi lewat VITE_VAPID_PUBLIC_KEY.
const KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY
export const pushConfigured = !!KEY

const isNative = () => !!window.Capacitor?.isNativePlatform?.()
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true

function b64ToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Alasan notifikasi belum bisa diaktifkan, atau '' bila bisa.
export function pushBlocker() {
  if (!pushConfigured) return 'Notifikasi belum dikonfigurasi di server.'
  if (isNative()) return 'Notifikasi belum tersedia di aplikasi APK. Pakai versi browser atau PWA.'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return ios() && !standalone()
      ? 'Di iPhone, pasang dulu ke Layar Utama (Safari → Bagikan → Tambah ke Layar Utama), lalu buka dari ikonnya.'
      : 'Browser ini belum mendukung notifikasi.'
  }
  return ''
}

// Kirim notifikasi ke anggota lain. Gagal diam-diam: tidak boleh mengganggu pengiriman pesan.
export function sendPush(payload) {
  if (!pushConfigured || isNative()) return
  supabase.functions.invoke('push', { body: payload }).catch(() => {})
}

export function usePush() {
  const blocker = pushBlocker()
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'denied'))
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const check = useCallback(async () => {
    if (blocker) return
    try {
      const reg = await navigator.serviceWorker.ready
      setOn(!!(await reg.pushManager.getSubscription()) && Notification.permission === 'granted')
    } catch { /* abaikan */ }
  }, [blocker])
  useEffect(() => { check() }, [check])

  async function enable() {
    if (blocker) { setErr(blocker); return }
    setBusy(true); setErr('')
    try {
      const p = await Notification.requestPermission()
      setPerm(p)
      if (p !== 'granted') throw new Error('Izin notifikasi ditolak. Aktifkan lewat pengaturan situs di browser.')
      const reg = await navigator.serviceWorker.ready
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(KEY) }))
      const { error } = await supabase.rpc('save_push_subscription', {
        p_endpoint: sub.endpoint, p_p256dh: toB64(sub.getKey('p256dh')), p_auth: toB64(sub.getKey('auth')),
      })
      if (error) throw new Error('Gagal menyimpan notifikasi. Pastikan database sudah di-update (npm run db).')
      setOn(true)
    } catch (e) { setErr(e.message || 'Gagal mengaktifkan notifikasi.') }
    setBusy(false)
  }

  async function disable() {
    setBusy(true); setErr('')
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint })
        await sub.unsubscribe()
      }
      setOn(false)
    } catch (e) { setErr(e.message || 'Gagal mematikan notifikasi.') }
    setBusy(false)
  }

  return { blocker, perm, on, busy, err, enable, disable }
}
