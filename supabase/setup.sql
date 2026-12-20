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
