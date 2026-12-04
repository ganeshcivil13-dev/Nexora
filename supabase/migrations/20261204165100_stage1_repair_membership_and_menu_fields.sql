/*
# Stage 1 repair: membership function permissions and Stage 2 menu persistence columns

This migration is additive and non-destructive. It restores the authenticated
member helper and expands existing menu records without deleting rows.
*/

CREATE OR REPLACE FUNCTION public.is_restaurant_member(rid uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurants r
    WHERE r.id = rid
      AND (
        r.owner_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.staff s
          WHERE s.restaurant_id = r.id
            AND s.user_id = auth.uid()
            AND s.active = true
        )
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_restaurant_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_restaurant_member(uuid) TO authenticated;

ALTER TABLE public.menu_categories
  ADD COLUMN IF NOT EXISTS name_ta text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS name_ta text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS quantity numeric(12,3),
  ADD COLUMN IF NOT EXISTS preparation_time integer,
  ADD COLUMN IF NOT EXISTS kitchen_station text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_percent numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS dine_in boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS takeaway boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS todays_special boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS chef_special boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recommended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS seasonal boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS offer_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS portions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS modifiers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.menu_items DROP CONSTRAINT IF EXISTS menu_items_food_type_check;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_food_type_check
  CHECK (food_type IN ('veg', 'non-veg', 'egg'));

ALTER TABLE public.menu_items DROP CONSTRAINT IF EXISTS menu_items_tax_percent_check;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_tax_percent_check
  CHECK (tax_percent >= 0 AND tax_percent <= 100);

ALTER TABLE public.menu_items DROP CONSTRAINT IF EXISTS menu_items_preparation_time_check;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_preparation_time_check
  CHECK (preparation_time IS NULL OR preparation_time >= 0);

CREATE INDEX IF NOT EXISTS idx_menu_items_category_available
  ON public.menu_items(category_id, available);
CREATE INDEX IF NOT EXISTS idx_menu_items_display_order
  ON public.menu_items(restaurant_id, display_order);
CREATE INDEX IF NOT EXISTS idx_menu_categories_active_position
  ON public.menu_categories(restaurant_id, is_active, position);
