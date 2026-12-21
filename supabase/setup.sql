-- Sheet music sync: run this once in your Supabase project (Dashboard → SQL Editor → New query → Run).
-- Each signed-in user can only see and change their own rows and files.

create table if not exists public.scores (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  title text not null,
  added_at bigint not null,
  page_count integer,
  last_page integer not null default 0,
  updated_at bigint not null,
  annotations jsonb,
  annotations_updated_at bigint not null default 0,
  deleted boolean not null default false,
  primary key (user_id, id)
);

create table if not exists public.setlists (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  name text not null,
  created_at bigint not null,
  score_ids jsonb not null default '[]'::jsonb,
  updated_at bigint not null,
  deleted boolean not null default false,
  primary key (user_id, id)
);

alter table public.scores enable row level security;
alter table public.setlists enable row level security;

-- Newer Supabase projects don't give the app's roles access to new tables automatically.
-- Signed-in users get access here; the policies below limit them to their own rows.
grant select, insert, update, delete on public.scores to authenticated;
grant select, insert, update, delete on public.setlists to authenticated;

drop policy if exists "Own scores" on public.scores;
create policy "Own scores" on public.scores
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Own setlists" on public.setlists;
create policy "Own setlists" on public.setlists
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Private bucket for the PDFs, stored as <user id>/<score id>.pdf
insert into storage.buckets (id, name, public)
values ('scores', 'scores', false)
on conflict (id) do nothing;

drop policy if exists "Read own score files" on storage.objects;
create policy "Read own score files" on storage.objects
  for select to authenticated
  using (bucket_id = 'scores' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Upload own score files" on storage.objects;
create policy "Upload own score files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'scores' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Replace own score files" on storage.objects;
create policy "Replace own score files" on storage.objects
  for update to authenticated
  using (bucket_id = 'scores' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'scores' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Delete own score files" on storage.objects;
create policy "Delete own score files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'scores' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Realtime: lets the app sync right away when another device (or the upload page) adds or
-- changes a score or setlist. Safe to run more than once.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'scores'
  ) then
    alter publication supabase_realtime add table public.scores;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'setlists'
  ) then
    alter publication supabase_realtime add table public.setlists;
  end if;
end $$;

-- Scores uploaded from a computer (the upload page) are marked so the app asks for a name
-- when they arrive. Safe to run more than once.
alter table public.scores add column if not exists needs_name boolean not null default false;

-- Settings that follow the account (theme, reading options, shortcuts, metronome, tuner…).
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at bigint not null default 0
);
alter table public.user_settings enable row level security;
grant select, insert, update, delete on public.user_settings to authenticated;
drop policy if exists "Own settings" on public.user_settings;
create policy "Own settings" on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Practice log, so it follows the account and shows on the website.
-- Time is stored per device (each device adds its own minutes; totals are summed), and each
-- day has one note (the newest edit wins). Safe to run more than once.
create table if not exists public.practice_time (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  device_id text not null,
  day text not null,               -- "YYYY-MM-DD", the device's local date
  seconds integer not null default 0,
  updated_at bigint not null default 0,
  primary key (user_id, device_id, day)
);
create table if not exists public.practice_notes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day text not null,
  note text not null default '',
  updated_at bigint not null default 0,
  primary key (user_id, day)
);
alter table public.practice_time enable row level security;
alter table public.practice_notes enable row level security;
grant select, insert, update, delete on public.practice_time to authenticated;
grant select, insert, update, delete on public.practice_notes to authenticated;
drop policy if exists "Own practice time" on public.practice_time;
create policy "Own practice time" on public.practice_time
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists "Own practice notes" on public.practice_notes;
create policy "Own practice notes" on public.practice_notes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Practice time per piece: seconds with each score open, by score id ({"<score id>": 120}).
alter table public.practice_time add column if not exists scores jsonb not null default '{}'::jsonb;

-- Composer and tags of each score: {"composer": "...", "tags": ["Band"], "at": <ms changed>}.
alter table public.scores add column if not exists meta jsonb;

-- Setlists shared with bandmates. The owner creates and deletes their shares; anyone with a
-- code (signed in or not) reads one share through get_shared_setlist, so shares can't be listed.
-- Each score in `scores` carries a time-limited download link made by the owner.
create table if not exists public.shared_setlists (
  code text primary key,
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  scores jsonb not null default '[]'::jsonb,
  created_at bigint not null default 0,
  expires_at bigint not null default 0
);
alter table public.shared_setlists enable row level security;
grant select, insert, update, delete on public.shared_setlists to authenticated;
drop policy if exists "Own shared setlists" on public.shared_setlists;
create policy "Own shared setlists" on public.shared_setlists
  for all to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

create or replace function public.get_shared_setlist(share_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', s.name, 'scores', s.scores, 'expires_at', s.expires_at)
  from public.shared_setlists s
  where s.code = upper(share_code)
    and s.expires_at > (extract(epoch from now()) * 1000)::bigint;
$$;
revoke all on function public.get_shared_setlist(text) from public;
grant execute on function public.get_shared_setlist(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Account deletion. The app first removes the user's PDFs through the Storage API (deleting rows
-- here would leave the files behind), then calls this, which removes the account; every table
-- above is set to cascade, so scores, setlists, settings, practice log and shares go with it.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Limits, so one account can't fill the project. Edit the numbers to suit your plan.
-- 1) Total PDF storage per user: 2 GB (2147483648 bytes). Check that your plan's total file
--    storage covers your users; lower this if you expect many.
drop policy if exists "Upload own score files" on storage.objects;
create policy "Upload own score files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'scores'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (
      select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
      from storage.objects o
      where o.bucket_id = 'scores'
        and (storage.foldername(o.name))[1] = (select auth.uid())::text
    ) < 2147483648
  );

-- 2) Sizes of text columns. "not valid" applies them to new and changed rows only.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'scores_title_length') then
    alter table public.scores
      add constraint scores_title_length check (char_length(title) <= 500) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'scores_annotations_size') then
    alter table public.scores
      add constraint scores_annotations_size check (pg_column_size(annotations) <= 20000000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'setlists_name_length') then
    alter table public.setlists
      add constraint setlists_name_length check (char_length(name) <= 500) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'practice_notes_length') then
    alter table public.practice_notes
      add constraint practice_notes_length check (char_length(note) <= 5000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'user_settings_size') then
    alter table public.user_settings
      add constraint user_settings_size check (pg_column_size(settings) <= 200000) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Crash reports sent by the app (Settings -> About -> Send Crash Reports). Anyone using the app
-- may add a report; nobody but you (in the dashboard) can read them. Size limits keep them small.
create table if not exists public.error_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) <= 500),
  stack text not null default '' check (char_length(stack) <= 4000),
  source text not null default '' check (char_length(source) <= 40),
  app_version text not null default '' check (char_length(app_version) <= 40),
  platform text not null default '' check (char_length(platform) <= 20),
  os_version text not null default '' check (char_length(os_version) <= 40)
);
alter table public.error_reports enable row level security;
grant insert on public.error_reports to anon, authenticated;
drop policy if exists "Anyone can report an error" on public.error_reports;
create policy "Anyone can report an error" on public.error_reports
  for insert to anon, authenticated
  with check (true);
