-- Profile images: a personal avatar plus a logo for the startup or fund card.
-- Files live in the public `profile-images` bucket under `<user id>/...`; only the owner
-- can write inside their own folder. Public read keeps card rendering simple and fast.

alter table public.profiles
  add column avatar_url text not null default '';

alter table public.startups
  add column logo_url text not null default '';

alter table public.investor_profiles
  add column logo_url text not null default '';

-- 0001 revoked table-level updates; allow the avatar column as well.
grant update (avatar_url) on public.profiles to authenticated;

-- --------------------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images',
  'profile-images',
  true,
  2097152, -- 2 MB after the browser resizes the image
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public URLs are readable by anyone (the bucket is public); this also lets signed-in
-- users list their own folder so the client can clean up replaced images.
create policy "profile_images_read" on storage.objects
  for select using (bucket_id = 'profile-images');

create policy "profile_images_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "profile_images_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "profile_images_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
