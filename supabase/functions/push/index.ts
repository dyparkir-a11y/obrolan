// Edge Function "push": mengirim notifikasi (Web Push) ke anggota lain dalam percakapan.
// Dipanggil klien setelah mengirim pesan atau memulai telepon. Identitas pengirim diambil dari JWT, bukan dari isi permintaan.
// Rahasia yang dibutuhkan: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...).
// SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY sudah tersedia otomatis.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const cut = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Belum masuk' }, 401)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: u, error: uerr } = await admin.auth.getUser(token)
  if (uerr || !u?.user) return json({ error: 'Belum masuk' }, 401)
  const sender = u.user.id

  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json({ error: 'Permintaan tidak valid' }, 400) }
  const convId = String(b.conversation_id || '')
  const kind = b.kind === 'call' ? 'call' : 'message'
  if (!UUID.test(convId)) return json({ error: 'Percakapan tidak valid' }, 400)

  const { data: members } = await admin.from('conversation_members').select('user_id').eq('conversation_id', convId)
  const ids = (members || []).map((m: { user_id: string }) => m.user_id)
  if (!ids.includes(sender)) return json({ error: 'Bukan anggota percakapan' }, 403)
  const targets = ids.filter((i: string) => i !== sender)
  if (!targets.length) return json({ sent: 0 })

  const [{ data: conv }, { data: prof }, { data: subs }] = await Promise.all([
    admin.from('conversations').select('is_group,name').eq('id', convId).single(),
    admin.from('profiles').select('username,display_name').eq('id', sender).single(),
    admin.from('push_subscriptions').select('endpoint,p256dh,auth').in('user_id', targets),
  ])
  if (!subs?.length) return json({ sent: 0 })

  const who = cut(prof?.display_name || prof?.username || 'Seseorang', 40)
  let title: string, body: string
  if (kind === 'call') {
    title = who
    body = b.video ? 'Panggilan video masuk' : 'Panggilan suara masuk'
  } else {
    const preview = cut(b.preview, 120) || 'Pesan baru'
    title = conv?.is_group ? cut(conv.name, 40) : who
    body = conv?.is_group ? `${who}: ${preview}` : preview
  }
  const payload = JSON.stringify({
    kind, title, body, conversation_id: convId,
    call_id: kind === 'call' ? cut(b.call_id, 60) : undefined,
    video: kind === 'call' ? !!b.video : undefined,
  })

  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY')!,
    Deno.env.get('VAPID_PRIVATE_KEY')!,
  )

  let sent = 0
  const dead: string[] = []
  await Promise.all(subs.map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: kind === 'call' ? 45 : 86400, urgency: kind === 'call' ? 'high' : 'normal' },
      )
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) dead.push(s.endpoint)
    }
  }))
  if (dead.length) await admin.from('push_subscriptions').delete().in('endpoint', dead)
  return json({ sent })
})
