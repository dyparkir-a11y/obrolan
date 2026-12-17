-- Talk dy Talk: SKRIP PENYESUAIAN LENGKAP
-- Jalankan SEKALI di Supabase > SQL Editor jika database Anda dibuat dari versi lama schema.sql.
-- Menyusul semua fitur: foto/PDF, edit/hapus pesan, voice note, telepon, username, dan hak akses.
-- Aman dijalankan berulang kali. Jika ada error, seluruh perubahan dibatalkan (tidak setengah jadi).


-- ======================== migration_attachments.sql ========================
-- Jalankan sekali di Supabase > SQL Editor jika Anda sudah menjalankan schema.sql sebelumnya.
-- Menambah kirim foto (galeri/kamera) dan PDF.

alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size integer;

alter table public.messages alter column body set default '';

alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  length(body) <= 4000
  and (length(trim(body)) > 0 or attachment_path is not null)
  and (attachment_path is null or (
        attachment_path like conversation_id::text || '/%'
        and attachment_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf')
        and attachment_name is not null))
) not valid;

-- Bucket privat: file hanya bisa dilihat anggota percakapan terkait.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 10485760,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists attachments_insert on storage.objects;
create policy attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments'
              and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists attachments_select on storage.objects;
create policy attachments_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and public.is_member(((storage.foldername(name))[1])::uuid));

-- Daftar chat: tampilkan "Foto" / "Dokumen: nama.pdf" bila pesan terakhir berupa lampiran.
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid() and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'email', p.email, 'phone', p.phone, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.attachment_path is null then m.body
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;


-- ======================== migration_edit_delete.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_attachments.sql).
-- Menambah edit dan hapus pesan (hanya pesan milik sendiri).

alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  length(body) <= 4000
  and (deleted_at is not null or length(trim(body)) > 0 or attachment_path is not null)
  and (attachment_path is null or (
        attachment_path like conversation_id::text || '/%'
        and attachment_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf')
        and attachment_name is not null))
) not valid;

-- Edit: hanya pengirim, hanya pesan yang belum dihapus.
create or replace function public.edit_message(p_id bigint, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare m messages%rowtype;
begin
  select * into m from messages where id = p_id for update;
  if not found or m.sender_id <> auth.uid() or m.deleted_at is not null then
    raise exception 'Pesan tidak bisa diubah';
  end if;
  p_body := trim(coalesce(p_body, ''));
  if length(p_body) > 4000 then raise exception 'Pesan terlalu panjang'; end if;
  if p_body = '' and m.attachment_path is null then raise exception 'Pesan tidak boleh kosong'; end if;
  update messages set body = p_body, edited_at = now() where id = p_id;
end $$;

-- Hapus untuk semua orang. Mengembalikan path lampiran agar file ikut dihapus dari Storage.
create or replace function public.delete_message(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare m messages%rowtype;
begin
  select * into m from messages where id = p_id for update;
  if not found or m.sender_id <> auth.uid() then
    raise exception 'Pesan tidak bisa dihapus';
  end if;
  update messages
     set body = '', deleted_at = coalesce(deleted_at, now()),
         attachment_path = null, attachment_name = null,
         attachment_type = null, attachment_size = null
   where id = p_id;
  return m.attachment_path;
end $$;

revoke all on function public.edit_message(bigint, text) from public;
revoke all on function public.delete_message(bigint) from public;
grant execute on function public.edit_message(bigint, text) to authenticated;
grant execute on function public.delete_message(bigint) to authenticated;

-- Pengirim boleh menghapus file miliknya sendiri dari bucket.
drop policy if exists attachments_delete on storage.objects;
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and owner_id = auth.uid()::text);

-- Daftar chat: pesan dihapus tampil "Pesan dihapus".
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid()
         and m.deleted_at is null and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'email', p.email, 'phone', p.phone, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.deleted_at is not null then 'Pesan dihapus'
        when m.attachment_path is null then m.body
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;


-- ======================== migration_voice_calls.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_edit_delete.sql).
-- Menambah voice note dan pengamanan sinyal telepon.

-- ===== Voice note =====
alter table public.messages add column if not exists attachment_duration integer;

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  length(body) <= 4000
  and (deleted_at is not null or length(trim(body)) > 0 or attachment_path is not null)
  and (attachment_path is null or (
        attachment_path like conversation_id::text || '/%'
        and attachment_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf',
                                'audio/mp4','audio/webm','audio/ogg','audio/mpeg')
        and attachment_name is not null))
) not valid;

update storage.buckets
   set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','application/pdf',
                                  'audio/mp4','audio/webm','audio/ogg','audio/mpeg']
 where id = 'attachments';

-- Hapus pesan juga mengosongkan durasi.
create or replace function public.delete_message(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare m messages%rowtype;
begin
  select * into m from messages where id = p_id for update;
  if not found or m.sender_id <> auth.uid() then
    raise exception 'Pesan tidak bisa dihapus';
  end if;
  update messages
     set body = '', deleted_at = coalesce(deleted_at, now()),
         attachment_path = null, attachment_name = null,
         attachment_type = null, attachment_size = null, attachment_duration = null
   where id = p_id;
  return m.attachment_path;
end $$;

drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid()
         and m.deleted_at is null and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'email', p.email, 'phone', p.phone, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.deleted_at is not null then 'Pesan dihapus'
        when m.attachment_path is null then m.body
        when m.attachment_type like 'audio/%' then 'Pesan suara'
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;

-- ===== Telepon: sinyal WebRTC lewat Realtime (channel privat) =====
-- Topik "call:<id percakapan>" hanya bisa dibaca/ditulis anggota percakapan itu,
-- sehingga orang lain tidak bisa menyamar sebagai penelepon.
drop policy if exists call_signal_read on realtime.messages;
create policy call_signal_read on realtime.messages for select to authenticated
  using (case when realtime.topic() ~ '^call:[0-9a-f-]{36}$'
              then public.is_member(substr(realtime.topic(), 6)::uuid) else false end);

drop policy if exists call_signal_write on realtime.messages;
create policy call_signal_write on realtime.messages for insert to authenticated
  with check (case when realtime.topic() ~ '^call:[0-9a-f-]{36}$'
                   then public.is_member(substr(realtime.topic(), 6)::uuid) else false end);


-- ======================== migration_username.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_voice_calls.sql).
-- Chat dimulai dengan USERNAME (unik), bukan email atau no. HP.

alter table public.profiles add column if not exists username text;

-- Akun lama diberi username otomatis dari email/namanya (bisa diubah pemiliknya di aplikasi).
do $$
declare r record; base text; cand text; n int;
begin
  for r in select id, email, display_name from public.profiles where username is null order by created_at loop
    base := regexp_replace(lower(coalesce(nullif(split_part(coalesce(r.email, ''), '@', 1), ''), r.display_name, 'user')), '[^a-z0-9_]', '', 'g');
    if length(base) < 3 then base := 'user' || base; end if;
    base := left(base, 16);
    cand := base; n := 0;
    while exists (select 1 from public.profiles where username = cand) loop
      n := n + 1; cand := base || n::text;
    end loop;
    update public.profiles set username = cand where id = r.id;
  end loop;
end $$;

alter table public.profiles alter column username set not null;
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$');
alter table public.profiles drop constraint if exists profiles_username_key;
alter table public.profiles add constraint profiles_username_key unique (username);

-- Profil otomatis saat daftar: wajib username valid dan belum dipakai.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := lower(trim(coalesce(new.raw_user_meta_data ->> 'username', '')));
begin
  if u = '' then u := 'user' || substr(md5(random()::text || clock_timestamp()::text), 1, 8); end if;
  if u !~ '^[a-z0-9_]{3,20}$' then raise exception 'Username tidak valid'; end if;
  if exists (select 1 from public.profiles where username = u) then raise exception 'Username sudah dipakai'; end if;
  insert into public.profiles (id, email, phone, username, display_name)
  values (
    new.id,
    nullif(lower(new.email), ''),
    nullif(new.phone, ''),
    u,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      u
    )
  );
  return new;
end $$;

-- Cari pengguna HANYA dari username (awalan @ boleh).
create or replace function public.find_profile(p_id text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles
  where username = lower(regexp_replace(trim(coalesce(p_id, '')), '^@+', ''))
  limit 1
$$;

-- Dipakai formulir daftar untuk memeriksa ketersediaan username.
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(trim(coalesce(p_username, ''))) ~ '^[a-z0-9_]{3,20}$'
     and not exists (select 1 from profiles where username = lower(trim(p_username)))
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- Daftar chat: anggota ditampilkan dengan username (email/no. HP tidak lagi dibagikan).
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid()
         and m.deleted_at is null and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'username', p.username, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.deleted_at is not null then 'Pesan dihapus'
        when m.attachment_path is null then m.body
        when m.attachment_type like 'audio/%' then 'Pesan suara'
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;

-- Email dan no. HP tidak bisa dibaca pengguna lain lewat tabel profil.
-- Pemilik hanya boleh mengubah nama tampilan dan username.
revoke select on public.profiles from authenticated, anon;
grant select (id, username, display_name, created_at) on public.profiles to authenticated;
revoke update on public.profiles from authenticated, anon;
grant update (display_name, username) on public.profiles to authenticated;


-- ======================== fix_grants.sql ========================
-- Jalankan sekali di Supabase > SQL Editor.
-- Memperbaiki error 403 "permission denied" saat memuat daftar chat.
-- Aman dijalankan berulang kali.

grant usage on schema public to anon, authenticated;

-- Tabel yang dibaca/ditulis langsung oleh aplikasi (tetap dibatasi RLS per baris).
grant select on public.conversations, public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;

-- Profil: hanya kolom aman yang boleh dibaca (email dan no. HP tidak).
do $$
begin
  begin
    execute 'grant select (id, username, display_name, created_at) on public.profiles to authenticated';
    execute 'grant update (display_name, username) on public.profiles to authenticated';
  exception when undefined_column then
    -- migration_username.sql belum dijalankan
    execute 'grant select (id, display_name, email, phone, created_at) on public.profiles to authenticated';
    execute 'grant update (display_name) on public.profiles to authenticated';
  end;
end $$;

-- Fungsi yang dipanggil aplikasi.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('my_conversations','create_direct_chat','create_group','add_group_member',
                        'leave_group','mark_read','edit_message','delete_message','is_member',
                        'shares_conversation','find_profile')
  loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_proc where proname = 'username_available' and pronamespace = 'public'::regnamespace) then
    grant execute on function public.username_available(text) to anon, authenticated;
  end if;
end $$;

-- ======================== migration_profile.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_username.sql).
-- Profil: foto, bio ("info"), tampil di daftar chat dan info anggota.

alter table public.profiles
  add column if not exists avatar_path text,
  add column if not exists bio text;

alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len check (bio is null or length(bio) <= 140);
alter table public.profiles drop constraint if exists profiles_avatar_owner;
alter table public.profiles add constraint profiles_avatar_owner
  check (avatar_path is null or avatar_path like id::text || '/%');

-- Bucket foto profil (publik untuk dibaca, hanya pemilik yang bisa mengubah).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists avatars_select on storage.objects;
create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

grant select (avatar_path, bio) on public.profiles to authenticated;
grant update (avatar_path, bio) on public.profiles to authenticated;

-- Daftar chat: anggota membawa foto dan bio.
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid()
         and m.deleted_at is null and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'username', p.username,
                                         'avatar', p.avatar_path, 'bio', p.bio, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.deleted_at is not null then 'Pesan dihapus'
        when m.attachment_path is null then m.body
        when m.attachment_type like 'audio/%' then 'Pesan suara'
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;
grant execute on function public.my_conversations() to authenticated;

-- ======================== migration_call_history.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_profile.sql).
-- Riwayat panggilan. Dicatat oleh penelepon; kedua anggota chat bisa melihatnya.

create table if not exists public.calls (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  video boolean not null default false,
  status text not null check (status in ('completed','missed','declined','cancelled','failed')),
  duration integer not null default 0 check (duration >= 0),
  started_at timestamptz not null default now()
);
create index if not exists calls_conv_idx on public.calls (conversation_id, started_at desc);

alter table public.calls enable row level security;
drop policy if exists calls_select on public.calls;
create policy calls_select on public.calls for select to authenticated
  using (public.is_member(conversation_id));

-- Tidak ada akses tulis langsung; hanya lewat fungsi ini.
create or replace function public.log_call(p_id uuid, p_conv uuid, p_video boolean, p_status text, p_duration integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member(p_conv)
     or exists (select 1 from conversations where id = p_conv and is_group) then
    raise exception 'Tidak diizinkan';
  end if;
  if p_status not in ('completed','missed','declined','cancelled','failed') then
    raise exception 'Status tidak valid';
  end if;
  insert into calls (id, conversation_id, caller_id, video, status, duration)
  values (p_id, p_conv, auth.uid(), coalesce(p_video, false), p_status, greatest(0, least(coalesce(p_duration, 0), 86400)))
  on conflict (id) do nothing;
end $$;

revoke all on function public.log_call(uuid, uuid, boolean, text, integer) from public;
grant execute on function public.log_call(uuid, uuid, boolean, text, integer) to authenticated;
grant select on public.calls to authenticated;

-- ======================== migration_video.sql ========================
-- Jalankan sekali di Supabase > SQL Editor (setelah migration_call_history.sql).
-- Kirim video (rekam langsung dari kamera atau dari galeri). Batas 50 MB per berkas.

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  length(body) <= 4000
  and (deleted_at is not null or length(trim(body)) > 0 or attachment_path is not null)
  and (attachment_path is null or (
        attachment_path like conversation_id::text || '/%'
        and attachment_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf',
                                'audio/mp4','audio/webm','audio/ogg','audio/mpeg','video/mp4','video/webm','video/quicktime')
        and attachment_name is not null))
) not valid;

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','application/pdf','audio/mp4','audio/webm','audio/ogg','audio/mpeg','video/mp4','video/webm','video/quicktime']
 where id = 'attachments';

-- Daftar chat: pesan video tampil sebagai "Video".
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  id uuid, is_group boolean, name text, last_message_at timestamptz,
  last_body text, last_sender uuid, unread bigint, members jsonb
)
language sql stable security invoker set search_path = public as $$
  select
    c.id, c.is_group, c.name, c.last_message_at,
    lm.body, lm.sender_id,
    (select count(*) from messages m
       where m.conversation_id = c.id and m.sender_id <> auth.uid()
         and m.deleted_at is null and m.created_at > cm.last_read_at),
    (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'username', p.username,
                                         'avatar', p.avatar_path, 'bio', p.bio, 'role', x.role))
       from conversation_members x join profiles p on p.id = x.user_id
       where x.conversation_id = c.id)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  left join lateral (
    select
      case
        when m.deleted_at is not null then 'Pesan dihapus'
        when m.attachment_path is null then m.body
        when m.attachment_type like 'audio/%' then 'Pesan suara'
        when m.attachment_type like 'video/%' then case when length(trim(m.body)) > 0 then 'Video: ' || m.body else 'Video' end
        when m.attachment_type = 'application/pdf' then 'Dokumen: ' || m.attachment_name
        when length(trim(m.body)) > 0 then 'Foto: ' || m.body
        else 'Foto'
      end as body,
      m.sender_id
    from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;
grant execute on function public.my_conversations() to authenticated;


-- ======================== migration_push.sql ========================
-- Jalankan sekali (atau lewat "npm run db"). Langganan notifikasi (Web Push) per perangkat.
-- Tidak ada akses tabel langsung dari klien; hanya lewat dua fungsi di bawah. Fungsi server (Edge Function) memakai service role.

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- Satu perangkat milik satu akun: bila perangkat dipakai akun lain, langganan berpindah ke akun yang sedang masuk.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Tidak diizinkan'; end if;
  if p_endpoint is null or length(p_endpoint) < 10 or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 10 and 200 or coalesce(length(p_auth), 0) not between 4 and 100 then
    raise exception 'Data langganan tidak valid';
  end if;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Tidak diizinkan'; end if;
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;

revoke all on function public.save_push_subscription(text, text, text) from public;
revoke all on function public.remove_push_subscription(text) from public;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
