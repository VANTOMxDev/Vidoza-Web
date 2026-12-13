-- Vidoza Web: analysed-link history + usage stats.
-- Run this in the Supabase SQL editor (or `supabase db push`) after creating
-- the project, then set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.

create table if not exists public.download_history (
  id bigint generated always as identity primary key,
  url text not null,
  platform text not null,
  created_at timestamptz not null default now()
);

create index if not exists download_history_platform_idx
  on public.download_history (platform);
create index if not exists download_history_created_at_idx
  on public.download_history (created_at desc);

alter table public.download_history enable row level security;

-- Anonymous visitors may record an analysed link and read aggregate stats.
-- Column privileges keep the stored URLs themselves unreadable by anon:
-- only the platform column (for counts) is selectable. No update/delete.
revoke all on public.download_history from anon;
grant insert (url, platform) on public.download_history to anon;
grant select (platform) on public.download_history to anon;
drop policy if exists "anon insert history" on public.download_history;
create policy "anon insert history"
  on public.download_history for insert
  to anon
  with check (char_length(url) <= 2048 and char_length(platform) <= 32);

drop policy if exists "anon read history" on public.download_history;
create policy "anon read history"
  on public.download_history for select
  to anon
  using (true);
