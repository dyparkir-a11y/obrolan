-- Migrasi: tambah login dengan nomor HP.
-- Jalankan HANYA jika schema.sql versi lama sudah pernah dijalankan.

alter table public.profiles alter column email drop not null;
alter table public.profiles add column if not exists phone text unique;
alter table public.profiles add constraint profile_has_contact check (email is not null or phone is not null);

create or replace function public.handle_new_user() returns trigger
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

drop function if exists public.create_direct_chat(text);
drop function if exists public.create_group(text, text[]);
drop function if exists public.add_group_member(uuid, text);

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

create or replace function public.my_conversations()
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
    select m.body, m.sender_id from messages m
    where m.conversation_id = c.id order by m.created_at desc limit 1
  ) lm on true
  where cm.user_id = auth.uid()
  order by c.last_message_at desc;
$$;
