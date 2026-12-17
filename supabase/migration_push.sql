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
