-- Phase 2: hotel-specific menu variants, modifiers and combo offers.
-- Non-destructive: CREATE TABLE/INDEX IF NOT EXISTS and no existing object deletion.

CREATE TABLE IF NOT EXISTS menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  category_id uuid,
  name text NOT NULL,
  name_ta text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  base_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_price >= 0),
  food_type text NOT NULL DEFAULT 'veg' CHECK (food_type IN ('veg','non-veg','egg')),
  image_url text NOT NULL DEFAULT '',
  quantity numeric(12,3),
  preparation_time integer CHECK (preparation_time IS NULL OR preparation_time >= 0),
  kitchen_station text NOT NULL DEFAULT '',
  tax_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  allergens jsonb NOT NULL DEFAULT '[]'::jsonb,
  dine_in boolean NOT NULL DEFAULT true,
  takeaway boolean NOT NULL DEFAULT true,
  featured boolean NOT NULL DEFAULT false,
  todays_special boolean NOT NULL DEFAULT false,
  chef_special boolean NOT NULL DEFAULT false,
  recommended boolean NOT NULL DEFAULT false,
  seasonal boolean NOT NULL DEFAULT false,
  offer_label text NOT NULL DEFAULT '',
  display_order integer NOT NULL DEFAULT 0,
  portions jsonb NOT NULL DEFAULT '[]'::jsonb,
  modifiers jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  name_en text NOT NULL,
  name_ta text NOT NULL DEFAULT '',
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_category_en
  ON menu_categories(restaurant_id, lower(btrim(name_en)));
CREATE INDEX IF NOT EXISTS idx_menu_categories_hotel_position
  ON menu_categories(restaurant_id, position);
CREATE INDEX IF NOT EXISTS idx_menu_items_hotel_category_available
  ON menu_items(restaurant_id, category_id, is_available);
CREATE INDEX IF NOT EXISTS idx_menu_items_hotel_display
  ON menu_items(restaurant_id, display_order);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_menu_items_category'
      AND conrelid = 'menu_items'::regclass
  ) THEN
    ALTER TABLE menu_items
      ADD CONSTRAINT fk_menu_items_category
      FOREIGN KEY (category_id) REFERENCES menu_categories(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS menu_item_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id uuid NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  variant_name_ta text NOT NULL,
  variant_name_en text NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_item_variant_en
  ON menu_item_variants(menu_item_id, lower(btrim(variant_name_en)));
CREATE INDEX IF NOT EXISTS idx_menu_item_variants_item_order
  ON menu_item_variants(menu_item_id, display_order);

CREATE TABLE IF NOT EXISTS modifier_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  group_name_ta text NOT NULL,
  group_name_en text NOT NULL,
  selection_type text NOT NULL DEFAULT 'multiple'
  CHECK (selection_type IN ('single', 'multiple')),
  minimum_selections integer NOT NULL DEFAULT 0 CHECK (minimum_selections >= 0),
  maximum_selections integer NOT NULL DEFAULT 1 CHECK (maximum_selections >= 1),
  is_required boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (selection_type = 'single' AND maximum_selections = 1)
    OR selection_type = 'multiple'
  ),
  CHECK (minimum_selections <= maximum_selections)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_modifier_group_en
  ON modifier_groups(restaurant_id, lower(btrim(group_name_en)));
CREATE INDEX IF NOT EXISTS idx_modifier_groups_restaurant
  ON modifier_groups(restaurant_id, display_order);

CREATE TABLE IF NOT EXISTS menu_item_modifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modifier_group_id uuid NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  modifier_name_ta text NOT NULL,
  modifier_name_en text NOT NULL,
  additional_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (additional_price >= 0),
  is_available boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_item_modifier_en
  ON menu_item_modifiers(modifier_group_id, lower(btrim(modifier_name_en)));
CREATE INDEX IF NOT EXISTS idx_menu_item_modifiers_group_order
  ON menu_item_modifiers(modifier_group_id, display_order);

CREATE TABLE IF NOT EXISTS menu_item_modifier_assignments (
  menu_item_id uuid NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  modifier_group_id uuid NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (menu_item_id, modifier_group_id),
  CONSTRAINT uq_assignment_hotel
    UNIQUE (menu_item_id, modifier_group_id)
);

CREATE OR REPLACE FUNCTION validate_menu_modifier_assignment_hotel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  item_hotel uuid;
  group_hotel uuid;
BEGIN
  SELECT restaurant_id INTO item_hotel FROM menu_items WHERE id = NEW.menu_item_id;
  SELECT restaurant_id INTO group_hotel FROM modifier_groups WHERE id = NEW.modifier_group_id;
  IF item_hotel IS NULL OR group_hotel IS NULL OR item_hotel <> group_hotel THEN
    RAISE EXCEPTION 'Menu item and modifier group must belong to the same hotel';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_validate_menu_modifier_assignment_hotel ON menu_item_modifier_assignments;
CREATE TRIGGER trg_validate_menu_modifier_assignment_hotel
BEFORE INSERT OR UPDATE ON menu_item_modifier_assignments
FOR EACH ROW EXECUTE FUNCTION validate_menu_modifier_assignment_hotel();

CREATE TABLE IF NOT EXISTS combo_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  combo_name_ta text NOT NULL,
  combo_name_en text NOT NULL,
  description_ta text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  combo_image text NOT NULL DEFAULT '',
  regular_total_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (regular_total_price >= 0),
  combo_price numeric(12,2) NOT NULL CHECK (combo_price >= 0),
  valid_from timestamptz,
  valid_until timestamptz,
  is_available boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_combo_offer_en
  ON combo_offers(restaurant_id, lower(btrim(combo_name_en)));
CREATE INDEX IF NOT EXISTS idx_combo_offers_restaurant_order
  ON combo_offers(restaurant_id, display_order);

CREATE TABLE IF NOT EXISTS combo_offer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  combo_offer_id uuid NOT NULL REFERENCES combo_offers(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  is_optional boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_combo_offer_item
  ON combo_offer_items(combo_offer_id, menu_item_id);
CREATE INDEX IF NOT EXISTS idx_combo_offer_items_offer
  ON combo_offer_items(combo_offer_id);

CREATE OR REPLACE FUNCTION validate_combo_item_hotel()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  combo_hotel uuid;
  item_hotel uuid;
BEGIN
  SELECT restaurant_id INTO combo_hotel FROM combo_offers WHERE id = NEW.combo_offer_id;
  SELECT restaurant_id INTO item_hotel FROM menu_items WHERE id = NEW.menu_item_id;
  IF combo_hotel IS NULL OR item_hotel IS NULL OR combo_hotel <> item_hotel THEN
    RAISE EXCEPTION 'Combo offer and menu item must belong to the same hotel';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_validate_combo_item_hotel ON combo_offer_items;
CREATE TRIGGER trg_validate_combo_item_hotel
BEFORE INSERT OR UPDATE ON combo_offer_items
FOR EACH ROW EXECUTE FUNCTION validate_combo_item_hotel();

CREATE TABLE IF NOT EXISTS order_item_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  menu_item_id uuid,
  combo_offer_id uuid,
  item_name_snapshot text NOT NULL,
  variant_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  modifiers_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  combo_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  base_unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_unit_price >= 0),
  modifiers_unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (modifiers_unit_price >= 0),
  final_unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (final_unit_price >= 0),
  final_total_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (final_total_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_item_snapshots_order
  ON order_item_snapshots(order_id);
CREATE INDEX IF NOT EXISTS idx_order_item_snapshots_restaurant
  ON order_item_snapshots(restaurant_id);
