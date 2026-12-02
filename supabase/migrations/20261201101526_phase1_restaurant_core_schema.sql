/*
# Phase 1: Core multi-tenant restaurant schema

1. New Tables
   - `restaurants` — one row per restaurant tenant (unique restaurant ID).
     Columns: id (uuid), owner_id (uuid, the auth user who owns it),
     name, owner_name, email, mobile, address, created_at.
   - `staff` — restaurant staff records (waiters/kitchen), per restaurant.
     Columns: id, restaurant_id, name, role ('waiter'|'kitchen'|'manager'),
     pin (plain staff PIN for future waiter app; owners never store passwords here),
     active, created_at.
   - `menu_categories` — menu sections per restaurant (Biriyani, Tiffin, ...).
     Columns: id, restaurant_id, name, position, created_at.
   - `menu_items` — food items per restaurant.
     Columns: id, restaurant_id, category_id (nullable), name, price (numeric),
     image_url, available (boolean), created_at.
   - `orders` — customer/waiter orders per restaurant.
     Columns: id, restaurant_id, order_number, customer_name, items_text (legacy
     free-text summary), total_amount, status ('Pending'|'Preparing'|'Delivered'),
     source ('walkin'|'qr'|'waiter'), table_number, created_at.
   - `order_items` — individual items inside an order.
     Columns: id, order_id, menu_item_id (nullable), name, price, quantity.

2. Modified Tables
   - `auth.users` is referenced only; no changes made to it.

3. Security
   - RLS enabled on every new table.
   - `restaurants`: the owner sees/edits only their own restaurant row.
     Public signup writes are handled client-side: the INSERT policy checks that
     the authenticated user inserts a row owned by themselves (owner_id = auth.uid()).
   - `staff`, `menu_categories`, `menu_items`, `orders`, `order_items`:
     every operation checks membership of the owning restaurant via
     `restaurant_members` logic: user must be the restaurant owner
     (restaurants.owner_id = auth.uid()) or an active staff row linked to
     their user id. Owner columns on child rows default to the parent
     restaurant via foreign keys; WITH CHECK clauses re-verify the tenant link
     so one restaurant can never read or write another's data.
   - Grants: SELECT/INSERT/UPDATE/DELETE for `authenticated` only (this phase
     has a sign-in app); no anon grants yet (QR customer ordering is a later
     phase and will get its own scoped public-read policy).

4. Notes
   - No passwords are ever stored in this schema; owners authenticate through
     Supabase Auth (bcrypt-hashed, server-side).
   - All tables are safe to re-run (IF NOT EXISTS / DROP POLICY IF EXISTS).
*/

-- ============ restaurants ============
CREATE TABLE IF NOT EXISTS restaurants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  owner_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  mobile text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;

-- ============ staff ============
CREATE TABLE IF NOT EXISTS staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'waiter' CHECK (role IN ('waiter', 'kitchen', 'manager')),
  pin text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE staff ENABLE ROW LEVEL SECURITY;

-- ============ menu_categories ============
CREATE TABLE IF NOT EXISTS menu_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;

-- ============ menu_items ============
CREATE TABLE IF NOT EXISTS menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  category_id uuid REFERENCES menu_categories(id) ON DELETE SET NULL,
  name text NOT NULL,
  price numeric(10,2) NOT NULL DEFAULT 0,
  image_url text NOT NULL DEFAULT '',
  available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;

-- ============ orders ============
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  order_number integer NOT NULL DEFAULT 1,
  customer_name text NOT NULL DEFAULT 'Walk-in Customer',
  items_text text NOT NULL DEFAULT '',
  total_amount numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Preparing', 'Delivered')),
  source text NOT NULL DEFAULT 'walkin' CHECK (source IN ('walkin', 'qr', 'waiter')),
  table_number integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

-- ============ order_items ============
CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id uuid REFERENCES menu_items(id) ON DELETE SET NULL,
  name text NOT NULL,
  price numeric(10,2) NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1
);

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

-- ============ indexes ============
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant ON menu_items(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_menu_categories_restaurant ON menu_categories(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant ON orders(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created ON orders(restaurant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_staff_restaurant ON staff(restaurant_id);

-- ============ restaurants policies ============
DROP POLICY IF EXISTS "Owners can view own restaurant" ON restaurants;
CREATE POLICY "Owners can view own restaurant"
ON restaurants FOR SELECT
TO authenticated
USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners can insert own restaurant" ON restaurants;
CREATE POLICY "Owners can insert own restaurant"
ON restaurants FOR INSERT
TO authenticated
WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners can update own restaurant" ON restaurants;
CREATE POLICY "Owners can update own restaurant"
ON restaurants FOR UPDATE
TO authenticated
USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners can delete own restaurant" ON restaurants;
CREATE POLICY "Owners can delete own restaurant"
ON restaurants FOR DELETE
TO authenticated
USING (owner_id = auth.uid());

-- ============ helper: is the caller an owner or staff member of restaurant X?
-- (used by all child-table policies; reads restaurants + staff)
CREATE OR REPLACE FUNCTION public.is_restaurant_member(rid uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM restaurants r
    WHERE r.id = rid
      AND (r.owner_id = auth.uid()
           OR EXISTS (
             SELECT 1 FROM staff s
             WHERE s.restaurant_id = r.id
               AND s.user_id = auth.uid()
               AND s.active = true
           ))
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_restaurant_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_restaurant_member(uuid) TO authenticated;

-- ============ staff policies ============
DROP POLICY IF EXISTS "Members can view restaurant staff" ON staff;
CREATE POLICY "Members can view restaurant staff"
ON staff FOR SELECT
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Owners can insert staff" ON staff;
CREATE POLICY "Owners can insert staff"
ON staff FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM restaurants r WHERE r.id = restaurant_id AND r.owner_id = auth.uid())
);

DROP POLICY IF EXISTS "Owners can update staff" ON staff;
CREATE POLICY "Owners can update staff"
ON staff FOR UPDATE
TO authenticated
USING (
  EXISTS (SELECT 1 FROM restaurants r WHERE r.id = restaurant_id AND r.owner_id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM restaurants r WHERE r.id = restaurant_id AND r.owner_id = auth.uid())
);

DROP POLICY IF EXISTS "Owners can delete staff" ON staff;
CREATE POLICY "Owners can delete staff"
ON staff FOR DELETE
TO authenticated
USING (
  EXISTS (SELECT 1 FROM restaurants r WHERE r.id = restaurant_id AND r.owner_id = auth.uid())
);

-- ============ menu_categories policies ============
DROP POLICY IF EXISTS "Members can view menu categories" ON menu_categories;
CREATE POLICY "Members can view menu categories"
ON menu_categories FOR SELECT
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can insert menu categories" ON menu_categories;
CREATE POLICY "Members can insert menu categories"
ON menu_categories FOR INSERT
TO authenticated
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can update menu categories" ON menu_categories;
CREATE POLICY "Members can update menu categories"
ON menu_categories FOR UPDATE
TO authenticated
USING (public.is_restaurant_member(restaurant_id))
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can delete menu categories" ON menu_categories;
CREATE POLICY "Members can delete menu categories"
ON menu_categories FOR DELETE
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

-- ============ menu_items policies ============
DROP POLICY IF EXISTS "Members can view menu items" ON menu_items;
CREATE POLICY "Members can view menu items"
ON menu_items FOR SELECT
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can insert menu items" ON menu_items;
CREATE POLICY "Members can insert menu items"
ON menu_items FOR INSERT
TO authenticated
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can update menu items" ON menu_items;
CREATE POLICY "Members can update menu items"
ON menu_items FOR UPDATE
TO authenticated
USING (public.is_restaurant_member(restaurant_id))
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can delete menu items" ON menu_items;
CREATE POLICY "Members can delete menu items"
ON menu_items FOR DELETE
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

-- ============ orders policies ============
DROP POLICY IF EXISTS "Members can view orders" ON orders;
CREATE POLICY "Members can view orders"
ON orders FOR SELECT
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can insert orders" ON orders;
CREATE POLICY "Members can insert orders"
ON orders FOR INSERT
TO authenticated
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can update orders" ON orders;
CREATE POLICY "Members can update orders"
ON orders FOR UPDATE
TO authenticated
USING (public.is_restaurant_member(restaurant_id))
WITH CHECK (public.is_restaurant_member(restaurant_id));

DROP POLICY IF EXISTS "Members can delete orders" ON orders;
CREATE POLICY "Members can delete orders"
ON orders FOR DELETE
TO authenticated
USING (public.is_restaurant_member(restaurant_id));

-- ============ order_items policies ============
DROP POLICY IF EXISTS "Members can view order items" ON order_items;
CREATE POLICY "Members can view order items"
ON order_items FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_items.order_id
      AND public.is_restaurant_member(o.restaurant_id)
  )
);

DROP POLICY IF EXISTS "Members can insert order items" ON order_items;
CREATE POLICY "Members can insert order items"
ON order_items FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_items.order_id
      AND public.is_restaurant_member(o.restaurant_id)
  )
);

DROP POLICY IF EXISTS "Members can update order items" ON order_items;
CREATE POLICY "Members can update order items"
ON order_items FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_items.order_id
      AND public.is_restaurant_member(o.restaurant_id)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_items.order_id
      AND public.is_restaurant_member(o.restaurant_id)
  )
);

DROP POLICY IF EXISTS "Members can delete order items" ON order_items;
CREATE POLICY "Members can delete order items"
ON order_items FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_items.order_id
      AND public.is_restaurant_member(o.restaurant_id)
  )
);

-- ============ grants (authenticated only — sign-in app) ============
GRANT SELECT, INSERT, UPDATE, DELETE ON restaurants TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON staff TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON menu_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON menu_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON order_items TO authenticated;
