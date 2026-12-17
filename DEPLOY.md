# Deploy: VS Code + Vercel + Supabase

## 1. Supabase (database + penyimpanan foto di cloud)
1. Buat project di https://supabase.com (pilih region Singapore agar cepat dari Indonesia).
2. **SQL Editor** → tempel seluruh isi `supabase/schema.sql` → **Run**.
   (Sudah termasuk: chat, grup, foto/PDF, edit dan hapus pesan, bucket `attachments`.)
   Jika sebelumnya sudah memakai versi lama, jalankan migrasi berurutan:
   `migration_phone.sql` → `migration_attachments.sql` → `migration_edit_delete.sql` → `migration_voice_calls.sql` → `migration_username.sql` → `migration_profile.sql` → `migration_call_history.sql` → `migration_video.sql`.
3. Cek **Storage** → bucket `attachments` ada dan berstatus **Private**.
4. **Project Settings → API**: salin *Project URL* dan *anon public key* (jangan pakai service_role).
5. **Authentication → URL Configuration**: setelah Vercel jadi, isi *Site URL* dengan alamat Vercel Anda.

> Cara praktis: setelah `DATABASE_URL` diisi di `.env.local`, jalankan `npm run db` di VS Code (lihat README) sebagai pengganti menempel SQL di dashboard.

## 2. VS Code (Windows)
```
cd obrolan
copy .env.example .env.local     (isi URL dan anon key dari langkah 1)
npm install
npm run dev
```
Buka http://localhost:5173. `.env.local` tidak ikut ke GitHub.

## 3. GitHub
Di terminal VS Code:
```
git init
git add .
git commit -m "Obrolan"
git branch -M main
git remote add origin https://github.com/NAMA-ANDA/obrolan.git
git push -u origin main
```

## 4. Vercel
1. https://vercel.com → **Add New → Project** → pilih repo `obrolan` (preset **Vite** terdeteksi otomatis).
2. **Environment Variables**: isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`.
3. **Deploy**. Setiap `git push` berikutnya otomatis menerbitkan versi baru.

## Cara cepat tanpa GitHub (Vercel CLI dari VS Code)
```
npm i -g vercel
vercel          (login, ikuti pertanyaan)
vercel env add VITE_SUPABASE_URL
vercel env add VITE_SUPABASE_ANON_KEY
vercel --prod
```


## APK Android (unduh & pasang)

Aplikasi dibungkus dengan Capacitor; isinya selalu memuat `https://talkdytalk.vercel.app`, jadi setiap `git push` ke Vercel otomatis menjadi pembaruan aplikasi tanpa pasang ulang APK.

APK dibuat otomatis oleh GitHub (tanpa Android Studio):
1. Push proyek ke GitHub seperti biasa (folder `android/` dan `.github/workflows/android.yml` ikut).
2. Buka repo di GitHub, tab **Actions**, workflow **Build APK Android** (otomatis jalan, atau klik **Run workflow**). Tunggu sekitar 5-8 menit sampai hijau.
3. Buka tab **Releases** di repo, rilis **Talk dy Talk (APK terbaru)**, unduh `talkdytalk.apk`.
4. Di HP Android: buka file APK, izinkan "Pasang dari sumber ini", lalu pasang.

Jika repo privat, tautan Releases hanya bisa dibuka oleh akun yang punya akses; untuk dibagikan ke orang lain, jadikan repo publik atau unggah APK ke Google Drive. APK ini bertanda tangan debug (untuk dibagikan langsung). Untuk Play Store dibutuhkan build release bertanda tangan sendiri.
