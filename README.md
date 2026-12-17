# Talk dy Talk

Aplikasi chat mirip WhatsApp: login email, chat pribadi, grup, pesan realtime.
Stack: React + Vite + Tailwind v3, Supabase (Auth, Postgres, Realtime), deploy di Vercel.

## Setup

1. Buat project di https://supabase.com
2. Buka **SQL Editor**, tempel isi `supabase/schema.sql`, lalu **Run**
3. **Authentication → Providers → Email**: untuk uji coba, matikan "Confirm email" agar bisa langsung masuk setelah daftar
4. **Project Settings → API**: salin Project URL dan anon public key
5. Salin `.env.example` menjadi `.env.local`, isi kedua nilai tadi
6. Jalankan:

```
npm install
npm run dev
```

Daftar dengan dua email berbeda (misalnya di dua browser) untuk mencoba chat dan grup.

## Login dengan nomor HP

Kode di aplikasi sudah mendukung daftar/masuk dengan no. HP + kata sandi. Di Supabase ada dua pilihan:

- **Dengan verifikasi SMS (disarankan):** Authentication → Providers → Phone → aktifkan, lalu hubungkan penyedia SMS (Twilio, MessageBird, Vonage, atau Textlocal). SMS dikenakan biaya per pesan.
- **Tanpa SMS (hanya untuk uji coba):** di pengaturan Phone, matikan "Enable phone confirmations". Siapa pun bisa mendaftar dengan nomor orang lain, jadi jangan dipakai di produksi.

Nomor ditulis bebas (`0812...`, `+62812...`, `62812...`); aplikasi menyeragamkannya ke format `+62`. Satu akun memakai email **atau** nomor HP. Chat dan grup bisa dimulai dengan salah satunya.

Jika `schema.sql` versi lama sudah pernah dijalankan, jalankan `supabase/migration_phone.sql` (bukan `schema.sql` lagi).

## Update database dari VS Code

Tidak perlu menempel SQL di dashboard. Cukup sekali pengaturan:

1. Di Supabase, klik tombol **Connect** (bagian atas) → **Session pooler** → salin **URI**. Ganti `[YOUR-PASSWORD]` dengan kata sandi database proyek (lupa? **Project Settings → Database → Reset database password**). Jika kata sandi memuat simbol seperti `@` atau `#`, ganti dengan versi URL (`@` jadi `%40`, `#` jadi `%23`).
2. Di `.env.local`, tambahkan satu baris: `DATABASE_URL=...` (hasil salinan tadi).
3. Di terminal VS Code, jalankan `npm install` (sekali) lalu:

```
npm run db
```

Perintah ini menjalankan `supabase/catch_up.sql` ke database Anda dalam satu transaksi (gagal = semua dibatalkan) dan aman dijalankan berulang kali. Setiap kali ada fitur baru, timpa `supabase/catch_up.sql` dengan versi terbaru lalu jalankan `npm run db` lagi. Untuk file lain: `npm run db -- supabase/nama-file.sql`.

`DATABASE_URL` adalah kunci penuh ke database: jangan beri awalan `VITE_`, jangan commit (`.env.local` sudah diabaikan git), dan jangan isi di Vercel.

## Notifikasi (pesan dan panggilan masuk)

Memakai Web Push: bekerja di browser dan PWA (Android Chrome, komputer, iPhone iOS 16.4+ yang sudah dipasang ke Layar Utama). **Belum** tersedia di dalam APK (butuh Firebase, lihat catatan di bawah).

Pengaturan sekali:
1. Buat kunci: `npm run push:keys`. Muncul *Public Key* dan *Private Key*.
2. Database: `npm run db` (menambah tabel `push_subscriptions`).
3. Vercel: Settings → Environment Variables, tambah `VITE_VAPID_PUBLIC_KEY` = Public Key, lalu Redeploy. Untuk uji lokal, taruh juga di `.env.local`.
4. Supabase, rahasia untuk fungsi server (Private Key HANYA di sini): 
   `npx supabase login`, `npx supabase link --project-ref icydfkwvxilllqptxnwn`, lalu
   `npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:emailanda@contoh.com`
5. Pasang fungsinya: `npx supabase functions deploy push --no-verify-jwt`
   (Tanpa CLI: Supabase → Edge Functions → Deploy a new function → nama `push`, tempel isi `supabase/functions/push/index.ts`, matikan "Verify JWT"; rahasia diisi di Edge Functions → Secrets.)
6. Buka aplikasi, Profil → Notifikasi → **Aktifkan** di tiap perangkat.

Cara kerja: setelah pesan terkirim atau telepon dimulai, aplikasi memanggil fungsi `push`, yang memeriksa keanggotaan lalu mengirim notifikasi ke perangkat anggota lain. Ketuk notifikasi membuka percakapan; untuk telepon, penelepon mengulang undangan tiap 3 detik selama 45 detik sehingga lawan bicara yang baru membuka aplikasi tetap berdering.

Batasan: telepon tidak berdering penuh layar seperti WhatsApp (hanya notifikasi prioritas tinggi). Notifikasi di APK butuh Firebase Cloud Messaging.

## Deploy ke Vercel

Push ke GitHub (`.env.local` tidak ikut), import repo di Vercel (preset Vite), lalu isi
`VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` di dashboard Vercel.

## Pasang di HP (iPhone dan Android)

Setelah di-deploy ke Vercel (alamat harus HTTPS), Obrolan bisa dipasang sebagai aplikasi:

- **Android (Chrome):** muncul banner "Pasang Obrolan", atau menu ⋮ → Instal aplikasi.
- **iPhone/iPad (Safari):** tombol Bagikan → Tambahkan ke Layar Utama. Harus lewat Safari.

Aplikasi terbuka layar penuh dengan ikon sendiri. Ikon ada di `public/` (PNG 192, 512, maskable, dan Apple); ganti dengan logo kamu jika perlu.

Catatan: lewat cara ini aplikasi belum ada di Play Store atau App Store. Untuk itu, bungkus dengan Capacitor (lihat saran di chat).

## Emoji

Tombol emoji ada di kolom pesan. Papan ketik HP juga tetap bisa dipakai untuk emoji.

## Kirim foto, video, dan PDF

Tombol klip di samping kolom pesan membuka empat pilihan: **Galeri** (foto atau video, boleh beberapa sekaligus), **Foto** (langsung membuka kamera belakang), **Video** (langsung merekam), dan **PDF**. Di dalam kamera bawaan HP, ketuk ikon putar untuk pindah ke kamera depan atau belakang. Di komputer, pilihan Foto dan Video membuka pemilih file. Di komputer, foto juga bisa ditempel (Ctrl+V) atau diseret ke jendela chat.

- Foto diperkecil otomatis (maks. 1600 px) sebelum diunggah. PDF, GIF, dan video dikirim apa adanya. Batas 10 MB untuk foto dan PDF, 50 MB untuk video (batas file paket gratis Supabase), maksimal 10 berkas sekali kirim. Proyek lama: jalankan `supabase/migration_video.sql`.
- File disimpan di Supabase Storage, bucket privat `attachments`. Hanya anggota percakapan yang bisa membukanya (tautan sementara 1 jam).
- Proyek baru: `schema.sql` sudah memuat semuanya. Proyek lama: jalankan `supabase/migration_attachments.sql` sekali di SQL Editor.
- Paket gratis Supabase menyediakan 1 GB penyimpanan.

## Ubah dan hapus pesan

Pesan milik sendiri punya tombol titik tiga: **Ubah pesan** (muncul label "diedit") dan **Hapus untuk semua**. Pesan terhapus berubah menjadi "Pesan ini telah dihapus" bagi semua anggota; foto/PDF-nya ikut dihapus dari Storage. Hanya pengirim yang bisa mengubah atau menghapus, dan itu dijaga di database (fungsi `edit_message` dan `delete_message`), bukan hanya di tampilan. Proyek lama: jalankan `supabase/migration_edit_delete.sql`.

Panduan lengkap VS Code + GitHub + Vercel ada di `DEPLOY.md`.

## Voice note

Saat kolom pesan kosong, tombol kirim berubah menjadi **mikrofon**. Ketuk untuk mulai merekam, lalu **Kirim** atau **Batal**. Maksimal 5 menit. File disimpan di bucket `attachments` dan diputar dengan pemutar di dalam gelembung chat. Browser meminta izin mikrofon saat pertama kali, dan situs harus dibuka lewat https (Vercel sudah https).

## Telepon suara dan video (1-ke-1)

Ikon telepon dan kamera muncul di header chat pribadi. Panggilan memakai WebRTC, sinyalnya lewat Supabase Realtime di channel privat yang dijaga aturan database, jadi hanya dua anggota chat itu yang bisa saling memanggil.

Fitur panggilan:
- **Kamera depan/belakang:** pada panggilan video di HP, tombol putar kamera mengganti kamera tanpa memutus panggilan (tombol hanya muncul bila perangkat punya lebih dari satu kamera).
- **Riwayat panggilan:** tab **Panggilan** di daftar chat menampilkan panggilan keluar, masuk, tidak terjawab (merah), ditolak, beserta durasi, dengan tombol telepon balik. Proyek lama: jalankan `supabase/migration_call_history.sql` (atau `catch_up.sql`).

Batasan yang perlu Anda tahu:
- **Penerima harus membuka aplikasi** agar telepon berdering. Jika aplikasi tertutup, tidak ada dering (itu butuh notifikasi push/aplikasi native lewat Capacitor, belum termasuk).
- **Tanpa server TURN**, sebagian jaringan (misalnya dua HP di jaringan seluler operator tertentu) tidak bisa tersambung. Pada wifi yang sama atau jaringan biasa umumnya bisa. Untuk andal di semua jaringan, sewa layanan TURN (misalnya Metered, Twilio, atau coturn di VPS), lalu isi `VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_PASS` di `.env.local` dan di Vercel.
- **Telepon grup belum ada** (butuh layanan SFU seperti LiveKit).
- Proyek lama: jalankan `supabase/migration_voice_calls.sql` sekali. Pastikan di Supabase **Realtime → Settings** opsi *Allow public access* tidak perlu diubah; channel privat bekerja dengan aturan yang dipasang migrasi.

## Username

Chat dimulai dengan **username**, bukan email atau no. HP. Username unik (tidak boleh sama), 3–20 karakter huruf kecil, angka, atau `_`. Dipilih saat daftar, dan bisa diubah lewat tombol `@username` di pojok atas daftar chat. Email dan no. HP tidak lagi terlihat oleh pengguna lain.

Proyek lama: jalankan `supabase/migration_username.sql` sekali. Akun lama otomatis diberi username dari email atau namanya (misalnya `budi`), lalu pemiliknya bisa menggantinya.

## Profil

Tombol foto + `@username` di pojok atas daftar chat membuka **Profil saya**: ganti foto (dipotong persegi dan diperkecil otomatis), nama tampilan, username, dan info singkat (maks. 140 karakter). Foto tampil di daftar chat, header chat, info grup, dan layar telepon. Foto disimpan di bucket publik `avatars`. Proyek lama: jalankan `supabase/migration_profile.sql`, atau `catch_up.sql` yang sudah memuat semuanya.

## Catatan

- Pengguna hanya bisa memulai chat dengan email atau no. HP yang sudah terdaftar.
- Semua akses data dibatasi Row Level Security: hanya anggota percakapan yang bisa membaca atau mengirim pesan.
- Pembuatan chat/grup dan penambahan anggota lewat fungsi RPC (lihat `schema.sql`).
- Untuk dipasang sebagai aplikasi di HP, ganti ikon di `public/` dengan PNG 192 dan 512 px.
