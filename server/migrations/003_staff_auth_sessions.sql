-- Local staff authentication support.
-- Additive only; this migration is prepared but must be applied explicitly.

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_hotel_id
  ON staff(hotel_id, id);

INSERT INTO roles (id, name)
SELECT COALESCE((SELECT MAX(id) FROM roles), 0) + 1, 'cashier'
WHERE NOT EXISTS (
  SELECT 1 FROM roles WHERE name = 'cashier'
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  hotel_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_auth_sessions_staff_hotel
    FOREIGN KEY (hotel_id, staff_id)
    REFERENCES staff(hotel_id, id)
    ON DELETE CASCADE,
  CONSTRAINT auth_sessions_expiry_check
    CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_staff_active
  ON auth_sessions(staff_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
  ON auth_sessions(expires_at);
