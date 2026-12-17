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
