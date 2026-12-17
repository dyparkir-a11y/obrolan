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
