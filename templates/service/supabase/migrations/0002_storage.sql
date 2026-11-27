-- A PRIVATE bucket for uploads. Files are read and written only by the server with the service-role key.
-- No policies on storage.objects for this bucket: the browser (anon or signed-in) can list, read and write nothing.
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false)
on conflict (id) do nothing;
-- Later, if you move sign-in to Supabase Auth and let the browser read its own folder, one narrow policy:
-- create policy "own folder: read" on storage.objects for select to authenticated
--   using (bucket_id = 'uploads' and (storage.foldername(name))[2] = (select auth.jwt()->>'sub'));
