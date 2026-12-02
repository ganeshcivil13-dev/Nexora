/*
# Phase 1: Food image storage bucket

1. New Objects
   - Storage bucket `menu-images` (public read) — food photos, stored per
     restaurant in folders named `<restaurant_id>/<filename>`.
2. Security
   - Public SELECT (images must be viewable by customers in later phases).
   - INSERT / UPDATE / DELETE only for authenticated users who belong to the
     restaurant that owns the folder (owner or active staff).
3. Notes
   - Public read is intentional: menu images appear on public QR menus later.
   - Folder names are restaurant UUIDs, so writes are tenant-scoped.
*/

INSERT INTO storage.buckets (id, name, public)
VALUES ('menu-images', 'menu-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public can view menu images" ON storage.objects;
CREATE POLICY "Public can view menu images"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'menu-images');

DROP POLICY IF EXISTS "Members can upload menu images" ON storage.objects;
CREATE POLICY "Members can upload menu images"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'menu-images'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Members can update menu images" ON storage.objects;
CREATE POLICY "Members can update menu images"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'menu-images'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
)
WITH CHECK (
  bucket_id = 'menu-images'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Members can delete menu images" ON storage.objects;
CREATE POLICY "Members can delete menu images"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'menu-images'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);
