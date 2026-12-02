/*
# Phase 1 completion: extended restaurant settings and food details

1. Modified Tables
   - `restaurants` — new columns:
     - `logo_url` (text) — restaurant logo image URL.
     - `gst_number` (text) — GST registration number for billing.
     - `opening_hours` (text) — free-text opening hours, e.g. "10 AM - 11 PM".
   - `menu_items` — new columns:
     - `description` (text) — item description shown on menus.
     - `food_type` (text) — 'veg' or 'non-veg', defaults to 'veg'.

2. New Objects
   - Storage bucket `restaurant-logos` (public read) — logos stored per
     restaurant in folders named `<restaurant_id>/...`, same tenant-scoped
     write rules as menu images.

3. Security
   - No policy changes needed: table-level grants already cover new columns
     and all policies are row-level, so the new columns inherit the same
     per-restaurant isolation.
   - Logo bucket gets the same public-read / member-only-write pattern as
     the menu-images bucket.

4. Notes
   - Additive change only; no existing data is touched.
*/

-- ============ restaurants: new settings columns ============
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS logo_url text NOT NULL DEFAULT '';
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS gst_number text NOT NULL DEFAULT '';
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS opening_hours text NOT NULL DEFAULT '';

-- ============ menu_items: description + food type ============
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS food_type text NOT NULL DEFAULT 'veg' CHECK (food_type IN ('veg', 'non-veg'));

-- ============ restaurant logo storage ============
INSERT INTO storage.buckets (id, name, public)
VALUES ('restaurant-logos', 'restaurant-logos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public can view restaurant logos" ON storage.objects;
CREATE POLICY "Public can view restaurant logos"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'restaurant-logos');

DROP POLICY IF EXISTS "Members can upload restaurant logos" ON storage.objects;
CREATE POLICY "Members can upload restaurant logos"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'restaurant-logos'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Members can update restaurant logos" ON storage.objects;
CREATE POLICY "Members can update restaurant logos"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'restaurant-logos'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
)
WITH CHECK (
  bucket_id = 'restaurant-logos'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Members can delete restaurant logos" ON storage.objects;
CREATE POLICY "Members can delete restaurant logos"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'restaurant-logos'
  AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid)
);
