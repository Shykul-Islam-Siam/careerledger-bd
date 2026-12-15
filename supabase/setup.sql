-- CareerLedger BD: Supabase setup.
-- Run this once in your Supabase project: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- It is safe to run again.

-- 1. One workspace row per user. The app stores the whole personal workspace
--    (applications, exams, saved jobs, settings, CV list) as JSON in `data`.
create table if not exists public.workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Every save bumps `version`. Each device saves only if the version it last
-- saw is still current, so two devices cannot silently overwrite each other.
create or replace function public.bump_workspace_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists workspaces_bump_version on public.workspaces;
create trigger workspaces_bump_version
  before update on public.workspaces
  for each row execute function public.bump_workspace_version();

-- Row level security: each signed-in user can only touch their own row.
alter table public.workspaces enable row level security;
grant select, insert, update, delete on public.workspaces to authenticated;

drop policy if exists "Users read own workspace" on public.workspaces;
create policy "Users read own workspace" on public.workspaces
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users create own workspace" on public.workspaces;
create policy "Users create own workspace" on public.workspaces
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own workspace" on public.workspaces;
create policy "Users update own workspace" on public.workspaces
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own workspace" on public.workspaces;
create policy "Users delete own workspace" on public.workspaces
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 2. Private storage bucket for CV files, stored as <user id>/<cv id>/<file name>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cvs', 'cvs', false, 6291456,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read own CVs" on storage.objects;
create policy "Users read own CVs" on storage.objects
  for select to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users upload own CVs" on storage.objects;
create policy "Users upload own CVs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users update own CVs" on storage.objects;
create policy "Users update own CVs" on storage.objects
  for update to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users delete own CVs" on storage.objects;
create policy "Users delete own CVs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cvs' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 3. Let a signed-in user delete their own account (Settings -> Delete account).
--    The app removes the user's CV files first; the workspace row is removed by
--    the cascade on auth.users.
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

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
