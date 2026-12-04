-- Initial local foundation migration.
-- This migration is intentionally non-destructive and must be run only by
-- the backend migration command against the configured PostgreSQL database.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS hotels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  logo_url text NOT NULL DEFAULT '',
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO roles (id, name) VALUES
  (1, 'owner'),
  (2, 'manager'),
  (3, 'waiter'),
  (4, 'kitchen'),
  (5, 'billing')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  name text NOT NULL,
  username text NOT NULL,
  password_hash text NOT NULL,
  role_id smallint NOT NULL REFERENCES roles(id),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hotel_id, username)
);

CREATE INDEX IF NOT EXISTS idx_staff_hotel ON staff(hotel_id);
