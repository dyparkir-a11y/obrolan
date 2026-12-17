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
