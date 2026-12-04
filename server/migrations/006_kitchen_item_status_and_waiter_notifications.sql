-- Add KOT acceptance, per-item readiness history and waiter-ready notifications.
-- Existing orders and KOT records are retained; this migration is not run by the application.

ALTER TABLE kitchen_kot_tickets
  DROP CONSTRAINT IF EXISTS kitchen_kot_tickets_status_check;
ALTER TABLE kitchen_kot_tickets
  ADD CONSTRAINT kitchen_kot_tickets_status_check
  CHECK (status IN ('queued', 'accepted', 'preparing', 'ready', 'cancelled'));

ALTER TABLE kitchen_kot_status_history
  DROP CONSTRAINT IF EXISTS kitchen_kot_status_history_new_status_check;
ALTER TABLE kitchen_kot_status_history
  ADD CONSTRAINT kitchen_kot_status_history_new_status_check
  CHECK (new_status IN ('queued', 'accepted', 'preparing', 'ready', 'cancelled'));

ALTER TABLE kitchen_kot_items
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'queued';

UPDATE kitchen_kot_items i
SET status = k.status
FROM kitchen_kot_tickets k
WHERE k.restaurant_id = i.restaurant_id
  AND k.id = i.kot_ticket_id
  AND i.status = 'queued'
  AND k.status <> 'queued';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'kitchen_kot_items_status_check'
      AND conrelid = 'kitchen_kot_items'::regclass
  ) THEN
    ALTER TABLE kitchen_kot_items
      ADD CONSTRAINT kitchen_kot_items_status_check
      CHECK (status IN ('queued', 'accepted', 'preparing', 'ready', 'cancelled'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_kot_items_scope_id
  ON kitchen_kot_items(restaurant_id, id);

CREATE TABLE IF NOT EXISTS kitchen_kot_item_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  kot_item_id uuid NOT NULL,
  previous_status text,
  new_status text NOT NULL
    CHECK (new_status IN ('queued', 'accepted', 'preparing', 'ready', 'cancelled')),
  changed_by_staff_id uuid NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_kot_item_history_item
    FOREIGN KEY (restaurant_id, kot_item_id)
    REFERENCES kitchen_kot_items(restaurant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_kot_item_history_staff
    FOREIGN KEY (restaurant_id, changed_by_staff_id)
    REFERENCES staff(hotel_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_kot_item_history_item
  ON kitchen_kot_item_status_history(restaurant_id, kot_item_id, created_at);

CREATE TABLE IF NOT EXISTS waiter_ready_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  waiter_staff_id uuid NOT NULL,
  order_id uuid NOT NULL,
  kot_ticket_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (restaurant_id, kot_ticket_id),
  CONSTRAINT fk_waiter_ready_notification_order
    FOREIGN KEY (restaurant_id, order_id)
    REFERENCES dining_orders(restaurant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_waiter_ready_notification_ticket
    FOREIGN KEY (restaurant_id, kot_ticket_id, order_id)
    REFERENCES kitchen_kot_tickets(restaurant_id, id, order_id) ON DELETE RESTRICT,
  CONSTRAINT fk_waiter_ready_notification_staff
    FOREIGN KEY (restaurant_id, waiter_staff_id)
    REFERENCES staff(hotel_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_waiter_ready_notifications_staff
  ON waiter_ready_notifications(restaurant_id, waiter_staff_id, created_at DESC);
