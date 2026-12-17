-- Talk dy Talk: skema database Supabase
-- Jalankan seluruh file ini di Supabase > SQL Editor.

create extension if not exists pgcrypto;

-- ============ TABEL ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  avatar_path text,
  bio text check (bio is null or length(bio) <= 140),
  email text unique,
  phone text unique,
  display_name text not null,
  created_at timestamptz not null default now(),
  constraint profile_has_contact check (email is not null or phone is not null)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  name text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  constraint group_needs_name check (not is_group or (name is not null and length(trim(name)) > 0))
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.conversation_members (user_id);

create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  attachment_path text,
  attachment_name text,
  attachment_type text,
  attachment_size integer,
  attachment_duration integer,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_content_check check (
    length(body) <= 4000
    and (deleted_at is not null or length(trim(body)) > 0 or attachment_path is not null)
    and (attachment_path is null or (
          attachment_path like conversation_id::text || '/%'
          and attachment_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf',
                                'audio/mp4','audio/webm','audio/ogg','audio/mpeg',
                                'video/mp4','video/webm','video/quicktime')
          and attachment_name is not null))
  )
);
create index on public.messages (conversation_id, created_at desc);

-- ============ PROFIL OTOMATIS SAAT DAFTAR ============
create function public.handle_new_user() returns trigger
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


create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ FUNGSI BANTU ============
create function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from conversation_members
    where conversation_id = conv and user_id = auth.uid()
  )
$$;

create function public.shares_conversation(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from conversation_members a
    join conversation_members b on a.conversation_id = b.conversation_id
    where a.user_id = auth.uid() and b.user_id = other
  )
$$;

create function public.bump_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;

create trigger messages_bump
  after insert on public.messages
  for each row execute function public.bump_conversation();

-- ============ ROW LEVEL SECURITY ============
alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_conversation(id));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy conversations_select on public.conversations
  for select to authenticated
  using (public.is_member(id));

create policy members_select on public.conversation_members
  for select to authenticated
  using (public.is_member(conversation_id));

create policy messages_select on public.messages
  for select to authenticated
  using (public.is_member(conversation_id));

create policy messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- Tidak ada policy insert/update untuk conversations & conversation_members:
-- perubahan hanya lewat fungsi RPC di bawah.

-- ============ RPC ============
create function public.norm_phone(p text) returns text
language sql immutable as $$
  select case
    when regexp_replace(coalesce(p, ''), '\D', '', 'g') = '' then null
    when regexp_replace(p, '\D', '', 'g') like '0%' then '62' || substr(regexp_replace(p, '\D', '', 'g'), 2)
    when regexp_replace(p, '\D', '', 'g') like '8%' then '62' || regexp_replace(p, '\D', '', 'g')
    else regexp_replace(p, '\D', '', 'g')
  end
$$;

-- Cari pengguna hanya dari username
create function public.find_profile(p_id text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles
  where username = lower(regexp_replace(trim(coalesce(p_id, '')), '^@+', ''))
  limit 1
$$;


create function public.create_direct_chat(p_identifier text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  other uuid;
  conv uuid;
begin
  if me is null then raise exception 'Kamu belum masuk'; end if;

  other := public.find_profile(p_identifier);
  if other is null then
    raise exception 'Pengguna % belum terdaftar', trim(p_identifier);
  end if;
  if other = me then
    raise exception 'Tidak bisa memulai chat dengan diri sendiri';
  end if;

  select c.id into conv
  from conversations c
  where not c.is_group
    and exists (select 1 from conversation_members where conversation_id = c.id and user_id = me)
    and exists (select 1 from conversation_members where conversation_id = c.id and user_id = other)
  limit 1;
  if conv is not null then return conv; end if;

  insert into conversations (is_group, created_by) values (false, me) returning id into conv;
  insert into conversation_members (conversation_id, user_id) values (conv, me), (conv, other);
  return conv;
end $$;

create function public.create_group(p_name text, p_identifiers text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  conv uuid;
  v_id text;
  uid uuid;
begin
  if me is null then raise exception 'Kamu belum masuk'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Nama grup wajib diisi'; end if;

  insert into conversations (is_group, name, created_by)
  values (true, trim(p_name), me) returning id into conv;
  insert into conversation_members (conversation_id, user_id, role) values (conv, me, 'admin');

  foreach v_id in array coalesce(p_identifiers, '{}') loop
    continue when trim(v_id) = '';
    uid := public.find_profile(v_id);
    if uid is null then
      raise exception 'Pengguna % belum terdaftar', trim(v_id);
    end if;
    insert into conversation_members (conversation_id, user_id) values (conv, uid)
    on conflict do nothing;
  end loop;

  return conv;
end $$;

create function public.add_group_member(p_conversation uuid, p_identifier text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  uid uuid;
begin
  if not exists (
    select 1 from conversation_members m
    join conversations c on c.id = m.conversation_id
    where m.conversation_id = p_conversation and m.user_id = me and m.role = 'admin' and c.is_group
  ) then
    raise exception 'Hanya admin grup yang bisa menambah anggota';
  end if;

  uid := public.find_profile(p_identifier);
  if uid is null then
    raise exception 'Pengguna % belum terdaftar', trim(p_identifier);
  end if;

  insert into conversation_members (conversation_id, user_id) values (p_conversation, uid)
  on conflict do nothing;
end $$;

create function public.leave_group(p_conversation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  delete from conversation_members cm
  using conversations c
  where cm.conversation_id = p_conversation and cm.user_id = me
    and c.id = cm.conversation_id and c.is_group;

  if not exists (select 1 from conversation_members where conversation_id = p_conversation) then
    delete from conversations where id = p_conversation and is_group;
  elsif not exists (select 1 from conversation_members where conversation_id = p_conversation and role = 'admin') then
    update conversation_members set role = 'admin'
    where conversation_id = p_conversation
      and user_id = (select user_id from conversation_members
                     where conversation_id = p_conversation order by joined_at limit 1);
  end if;
end $$;

create function public.mark_read(p_conversation uuid) returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_read_at = now()
  where conversation_id = p_conversation and user_id = auth.uid();
$$;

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

-- ============ REALTIME ============
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversation_members;

-- Bucket privat: file hanya bisa dilihat anggota percakapan terkait.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 52428800,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf',
              'audio/mp4','audio/webm','audio/ogg','audio/mpeg',
              'video/mp4','video/webm','video/quicktime'])
on conflict (id) do update
  set public = false, file_size_limit = 52428800,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists attachments_insert on storage.objects;
create policy attachments_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments'
              and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists attachments_select on storage.objects;
create policy attachments_select on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
         and public.is_member(((storage.foldername(name))[1])::uuid));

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
         attachment_type = null, attachment_size = null, attachment_duration = null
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

-- Dipakai formulir daftar untuk memeriksa ketersediaan username.
create function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(trim(coalesce(p_username, ''))) ~ '^[a-z0-9_]{3,20}$'
     and not exists (select 1 from profiles where username = lower(trim(p_username)))
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- Email dan no. HP tidak bisa dibaca pengguna lain lewat tabel profil.
-- Pemilik hanya boleh mengubah nama tampilan dan username.
revoke select on public.profiles from authenticated, anon;
grant select (id, username, display_name, created_at) on public.profiles to authenticated;
revoke update on public.profiles from authenticated, anon;
grant update (display_name, username) on public.profiles to authenticated;

-- ===== Hak akses untuk Data API (wajib di proyek Supabase baru) =====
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

-- ===== Riwayat panggilan =====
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

-- ===== Notifikasi (Web Push) =====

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
