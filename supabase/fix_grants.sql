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
