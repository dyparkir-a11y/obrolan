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
