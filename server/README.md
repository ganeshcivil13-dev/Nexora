# Nexora Local Backend

This package contains the standalone Node.js and PostgreSQL foundation for Nexora. It does not replace or modify the existing React/Supabase frontend during Phase 1.

## Commands

```powers
npm.cmd install
npm.cmd run dev
npm.cmd run build
npm.cmd test
npm.cmd run migrate
```

Copy `.env.example` to `.env` and set the local PostgreSQL values. Never commit `.env`.

## API

- `GET /api/health` reports application availability.
- `GET /api/health/database` reports PostgreSQL connectivity.

## Database

The migration runner is non-destructive: it creates `schema_migrations` and applies SQL files from `migrations/` only once. The migration files create the local Phase 1 foundation for hotel, role and staff records.
