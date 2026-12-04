# Backend Modules

This directory is reserved for isolated local capabilities:

- `auth`: local user sessions and credential verification
- `rbac`: roles and permissions
- `restaurants`: hotel-level tenant records and settings
- `staff`: staff accounts and shifts
- `menu`: categories and menu items
- `orders`: order intake and status transitions
- `kitchen`: kitchen queue operations
- `billing`: bills, taxes and payments

Each module will expose typed services and Fastify route plugins without using Supabase or cloud services.
