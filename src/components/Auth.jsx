import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { toE164 } from '../lib/util'
import { cleanUsername } from './ProfileEdit'

function terjemah(msg = '') {
  if (/invalid login credentials/i.test(msg)) return 'Email/no. HP atau kata sandi salah.'
  if (/already registered/i.test(msg)) return 'Akun ini sudah terdaftar. Silakan masuk.'
  if (/at least 6/i.test(msg)) return 'Kata sandi minimal 6 karakter.'
  if (/email not confirmed/i.test(msg)) return 'Email belum dikonfirmasi. Buka tautan di email kamu.'
  if (/phone not confirmed/i.test(msg)) return 'Nomor HP belum diverifikasi. Daftar ulang untuk menerima kode baru.'
  if (/token has expired|otp.*(expired|invalid)|invalid.*otp/i.test(msg)) return 'Kode salah atau sudah kedaluwarsa.'
  if (/phone.*(disabled|not enabled)|unsupported phone provider/i.test(msg)) return 'Login dengan no. HP belum diaktifkan di Supabase.'
  if (/sms|twilio|messagebird|vonage|textlocal/i.test(msg)) return 'Pengiriman SMS belum diatur di Supabase.'
  if (/database error saving new user|username/i.test(msg)) return 'Username sudah dipakai atau tidak valid. Pilih username lain.'
  if (/rate limit|too many/i.test(msg)) return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.'
  return msg
}

const field =
  'w-full rounded-xl border border-line bg-white px-4 py-3 text-base outline-none focus:border-sea focus:ring-2 focus:ring-sea/20'

export default function Auth() {
  const [method, setMethod] = useState('email')
  const [mode, setMode] = useState('masuk')
  const [step, setStep] = useState('form')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [pw, setPw] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr(''); setInfo('')
    try {
      if (step === 'otp') {
        const { error } = await supabase.auth.verifyOtp({ phone: toE164(phone), token: otp.trim(), type: 'sms' })
        if (error) throw error
        return
      }

      if (mode === 'daftar') {
        if (username.length < 3) throw new Error('Username minimal 3 karakter (huruf kecil, angka, atau _).')
        const { data: free, error: e1 } = await supabase.rpc('username_available', { p_username: username })
        if (e1) throw e1
        if (!free) throw new Error(`Username @${username} sudah dipakai. Pilih yang lain.`)
      }

      if (method === 'email') {
        if (mode === 'masuk') {
          const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
          if (error) throw error
        } else {
          const { data, error } = await supabase.auth.signUp({
            email,
            password: pw,
            options: { emailRedirectTo: window.location.origin, data: { username, display_name: name.trim() || username } },
          })
          if (error) throw error
          if (!data.session) setInfo('Kami mengirim tautan konfirmasi ke email kamu. Buka tautan itu, lalu masuk.')
        }
      } else {
        const ph = toE164(phone)
        if (mode === 'masuk') {
          const { error } = await supabase.auth.signInWithPassword({ phone: ph, password: pw })
          if (error) throw error
        } else {
          const { data, error } = await supabase.auth.signUp({
            phone: ph,
            password: pw,
            options: { data: { username, display_name: name.trim() || username } },
          })
          if (error) throw error
          if (!data.session) {
            setStep('otp')
            setInfo(`Kode verifikasi dikirim lewat SMS ke ${ph}.`)
          }
        }
      }
    } catch (e) {
      setErr(terjemah(e.message))
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setErr(''); setInfo('')
    const { error } = await supabase.auth.resend({ type: 'sms', phone: toE164(phone) })
    if (error) setErr(terjemah(error.message))
    else setInfo('Kode baru sudah dikirim.')
  }

  function reset(next) {
    setErr(''); setInfo(''); setStep('form'); setOtp('')
    return next
  }

  const seg = (id, label) => (
    <button
      type="button"
      onClick={() => setMethod(reset(id))}
      className={`flex-1 py-2 rounded-full text-sm font-semibold ${method === id ? 'bg-sea text-white' : 'text-ink/70'}`}
    >
      {label}
    </button>
  )

  return (
    <div className="app-min-h grid place-items-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-sea tracking-tight">Talk dy Talk</h1>
          <p className="mt-2 text-ink/70">Ngobrol dengan teman dan grup. Masuk dengan email atau nomor HP.</p>
        </div>

        <div className="flex gap-1 bg-white border border-line rounded-full p-1 mb-4">
          {seg('email', 'Email')}
          {seg('hp', 'No. HP')}
        </div>

        <form onSubmit={submit} className="space-y-3">
          {step === 'otp' ? (
            <input
              className={field + ' tracking-widest text-center text-lg'}
              inputMode="numeric" autoComplete="one-time-code" placeholder="Kode SMS"
              value={otp} onChange={(e) => setOtp(e.target.value)} required autoFocus
            />
          ) : (
            <>
              {mode === 'daftar' && (
                <>
                  <input className={field} placeholder="Nama kamu" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
                  <div>
                    <input
                      className={field} placeholder="Username, contoh budi_01" value={username}
                      onChange={(e) => setUsername(cleanUsername(e.target.value))} required minLength={3}
                      autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" aria-describedby="uname-help"
                    />
                    <p id="uname-help" className="mt-1 text-xs text-ink/60">
                      Dipakai teman untuk memulai chat denganmu. 3–20 karakter: huruf kecil, angka, atau _. Tidak boleh sama dengan orang lain.
                    </p>
                  </div>
                </>
              )}
              {method === 'email' ? (
                <input className={field} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              ) : (
                <input className={field} type="tel" inputMode="tel" placeholder="No. HP, contoh 0812xxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} required autoComplete="tel" />
              )}
              <input className={field} type="password" placeholder="Kata sandi (min. 6 karakter)" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete={mode === 'masuk' ? 'current-password' : 'new-password'} />
            </>
          )}

          {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
          {info && <p className="text-sm text-sea-dark bg-sea-soft rounded-lg px-3 py-2">{info}</p>}

          <button disabled={busy} className="w-full rounded-xl bg-sea hover:bg-sea-dark disabled:opacity-60 text-white font-semibold py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea">
            {busy ? 'Tunggu sebentar…' : step === 'otp' ? 'Verifikasi' : mode === 'masuk' ? 'Masuk' : 'Buat akun'}
          </button>

          {step === 'otp' && (
            <div className="flex justify-between text-sm">
              <button type="button" onClick={resend} className="font-semibold text-sea hover:underline">Kirim ulang kode</button>
              <button type="button" onClick={() => reset()} className="text-ink/60 hover:underline">Ubah nomor</button>
            </div>
          )}
        </form>

        {step === 'form' && (
          <p className="mt-5 text-sm text-ink/70">
            {mode === 'masuk' ? 'Belum punya akun?' : 'Sudah punya akun?'}{' '}
            <button
              type="button"
              onClick={() => { setMode(mode === 'masuk' ? 'daftar' : 'masuk'); setErr(''); setInfo('') }}
              className="font-semibold text-sea hover:underline"
            >
              {mode === 'masuk' ? 'Daftar' : 'Masuk'}
            </button>
          </p>
        )}
        {!window.Capacitor?.isNativePlatform?.() && (
          <p className="mt-6 text-sm text-ink/70">
            <a href="/unduh" className="font-semibold text-sea hover:underline">Unduh aplikasi Android</a>
          </p>
        )}
      </div>
    </div>
  )
}
