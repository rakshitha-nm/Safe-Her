-- SafeHer — Supabase Storage for emergency audio evidence.
--
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run.
--
-- PREREQUISITE (dashboard, not SQL): Authentication -> Sign In / Providers ->
-- Third-party Auth -> Add provider -> Firebase -> project ID `safeher-3f2d2`.
-- Supabase then verifies Firebase ID tokens and rejects tokens from any other
-- Firebase project before they reach these policies.
--
-- Why the policies name the `anon` role: users sign in with Firebase, whose
-- tokens carry no `role` claim, so Supabase runs their requests as `anon`.
-- Adding `role: authenticated` needs Firebase Cloud Functions (Blaze plan).
-- Access is therefore decided by the verified token's issuer, audience and uid
-- rather than by role. The publishable key on its own has no `sub`, so it can
-- read and write nothing here.

-- 1. A private bucket. Nothing in it is reachable without a policy below; the
--    app plays clips through short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'evidence',
  'evidence',
  false,
  52428800, -- 50 MB, far above any clip
  array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2. The caller's Firebase uid — but only for a token issued by this app's
--    Firebase project. Null for anything else, which every policy treats as
--    "no access".
create or replace function public.firebase_uid()
returns text
language sql
stable
as $$
  select case
    when auth.jwt() ->> 'iss' = 'https://securetoken.google.com/safeher-3f2d2'
     and auth.jwt() ->> 'aud' = 'safeher-3f2d2'
    then auth.jwt() ->> 'sub'
  end
$$;

-- 3. Owner-only access. Object keys are `<firebaseUid>/<eventId>/<file>`, so
--    the first folder must equal the caller's uid.
drop policy if exists "evidence owner read" on storage.objects;
drop policy if exists "evidence owner insert" on storage.objects;
drop policy if exists "evidence owner update" on storage.objects;
drop policy if exists "evidence owner delete" on storage.objects;

-- Deliberately no UPDATE policy: a clip can never be overwritten, so whoever
-- holds an unlocked phone cannot replace a recording with silence.

create policy "evidence owner read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'evidence'
    and (storage.foldername(name))[1] = (select public.firebase_uid())
  );

create policy "evidence owner insert" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'evidence'
    and (storage.foldername(name))[1] = (select public.firebase_uid())
  );

-- Delete is allowed so the in-app privacy controls can erase evidence.
create policy "evidence owner delete" on storage.objects
  for delete to anon, authenticated
  using (
    bucket_id = 'evidence'
    and (storage.foldername(name))[1] = (select public.firebase_uid())
  );

-- 4. Caretakers.
--
-- A caretaker (family member with their own SafeHer account) may *play* the
-- recordings of a user who linked them. Supabase cannot see the link, which
-- lives in Firestore, so her phone mirrors it into this table: only she can add
-- or remove rows for herself. Caretakers get read access to her clips — never
-- insert or delete.
create table if not exists public.guardian_links (
  owner_uid    text not null,
  guardian_uid text not null,
  created_at   timestamptz not null default now(),
  primary key (owner_uid, guardian_uid)
);

alter table public.guardian_links enable row level security;
grant select, insert, delete on public.guardian_links to anon, authenticated;

drop policy if exists "guardian links owner insert" on public.guardian_links;
drop policy if exists "guardian links owner delete" on public.guardian_links;
drop policy if exists "guardian links read" on public.guardian_links;

create policy "guardian links owner insert" on public.guardian_links
  for insert to anon, authenticated
  with check (owner_uid = (select public.firebase_uid()));

create policy "guardian links owner delete" on public.guardian_links
  for delete to anon, authenticated
  using (owner_uid = (select public.firebase_uid()));

create policy "guardian links read" on public.guardian_links
  for select to anon, authenticated
  using (
    owner_uid = (select public.firebase_uid())
    or guardian_uid = (select public.firebase_uid())
  );

drop policy if exists "evidence guardian read" on storage.objects;

create policy "evidence guardian read" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'evidence'
    and exists (
      select 1 from public.guardian_links g
      where g.owner_uid = (storage.foldername(name))[1]
        and g.guardian_uid = (select public.firebase_uid())
    )
  );
