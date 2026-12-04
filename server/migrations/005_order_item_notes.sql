-- Preserve waiter-provided preparation notes in the immutable order-line snapshot.
ALTER TABLE order_item_snapshots
  ADD COLUMN IF NOT EXISTS item_note_snapshot text NOT NULL DEFAULT '';
