// Menjalankan file SQL ke database Supabase langsung dari terminal VS Code.
//   npm run db                              -> menjalankan supabase/catch_up.sql
//   npm run db -- supabase/nama-file.sql    -> menjalankan file lain
// Butuh DATABASE_URL di .env.local (lihat README). Semua perubahan dalam satu transaksi:
// jika ada error, semuanya dibatalkan.
import fs from 'node:fs'
import pg from 'pg'

function loadEnv(path) {
  if (!fs.existsSync(path)) return {}
  const out = {}
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#') || !t.includes('=')) continue
    const i = t.indexOf('=')
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return out
}

const url = process.env.DATABASE_URL || loadEnv('.env.local').DATABASE_URL
if (!url || /\[YOUR-PASSWORD\]|isi-/i.test(url)) {
  console.error('DATABASE_URL belum diisi di .env.local. Lihat README bagian "Update database dari VS Code".')
  process.exit(1)
}

const file = process.argv[2] || 'supabase/catch_up.sql'
if (!fs.existsSync(file)) { console.error('File tidak ditemukan:', file); process.exit(1) }
const sql = fs.readFileSync(file, 'utf8')

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
try {
  await client.connect()
} catch (e) {
  console.error('Gagal tersambung ke database:', e.message)
  console.error('Pastikan memakai alamat "Session pooler" dari Supabase (Connect) dan kata sandinya benar.')
  process.exit(1)
}

try {
  await client.query('begin')
  await client.query(sql)
  await client.query('commit')
  console.log(`Selesai: ${file} berhasil dijalankan.`)
} catch (e) {
  await client.query('rollback').catch(() => {})
  console.error('GAGAL (semua perubahan dibatalkan):', e.message)
  if (e.detail) console.error('Detail:', e.detail)
  if (e.hint) console.error('Petunjuk:', e.hint)
  process.exitCode = 1
} finally {
  await client.end()
}
