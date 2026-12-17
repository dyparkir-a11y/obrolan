-- Talk dy Talk: skema database Supabase
-- Jalankan seluruh file ini di Supabase > SQL Editor.

create extension if not exists pgcrypto;

-- ============ TABEL ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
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
                                'audio/mp4','audio/webm','audio/ogg','audio/mpeg')
          and attachment_name is not null))
  )
);
create index on public.messages (conversation_id, created_at desc);

-- ============ PROFIL OTOMATIS SAAT DAFTAR ============
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, phone, display_name)
  values (
    new.id,
    nullif(lower(new.email), ''),
    nullif(new.phone, ''),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      new.phone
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

-- Cari pengguna dari email (ada tanda @) atau nomor HP (08xx / +62xx / 62xx)
create function public.find_profile(p_id text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles
  where case
    when position('@' in coalesce(p_id, '')) > 0 then email = lower(trim(p_id))
    else phone = public.norm_phone(p_id)
  end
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

-- ============ REALTIME ============
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversation_members;

-- Bucket privat: file hanya bisa dilihat anggota percakapan terkait.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf',
              'audio/mp4','audio/webm','audio/ogg','audio/mpeg'])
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
