# Project memory

## Product intent & audience

- **NEXORA SMART MENU** — evolving from a single-restaurant menu app into a professional **Restaurant Management SaaS** for multiple hotels/restaurants.
- Target users: restaurant owners, waiters, kitchen staff, and customers (QR ordering).
- Core modules: Dashboard, Food Menu, Orders, Kitchen, Stock, Reports, Settings, QR Menu, Online.
- Planned SaaS capabilities: multi-tenant isolation, role-based auth (owner/waiter/kitchen), QR customer ordering, billing/payments, inventory, full reporting.

## Brand personality & voice

- Professional, hospitality-focused SaaS tone; clear and operational.
- Communicates as a tool for real restaurant operations — emphasizes speed, reliability, and ease of use.

## Visual design & UX direction

- React + Vite frontend; current UI is a dashboard-style admin layout.
- Existing screens: Dashboard with live counts + recent orders table; Food Menu CRUD with photo/category/price/availability; Orders list with status flow (Pending → Preparing → Delivered); Kitchen display as order cards; Stock as availability toggle; Reports as basic totals; QR Menu preview (no real QR yet); Settings form (restaurant name/phone/address, auto-saved to localStorage).
- "Add Food" is a form inside Food Menu, not a separate page.
- "Your Menu" / "Online" from user's list map to QR Menu preview and a static "System Online" badge — not yet functional.
- Future UX needs: public customer-facing menu page, real QR codes per table, waiter order-taking mode, printable invoices, chart-based reports with date ranges.

## Decisions, constraints & rationale

- **No code changes yet** — user explicitly requested analysis first; awaiting approval before implementation.
- Current data persistence is **localStorage only** — not permanent, not shared, not multi-device.
- **No auth** currently — anyone can access all data.
- **No database connected** — Supabase is available in the project and is the planned backend.
- Planned multi-tenant model: every data row tagged to a restaurant account for isolation.
- Phased plan proposed (user has not yet approved a starting phase):
  1. Database & owner login (Supabase: restaurants, menu_items, orders, order_items, staff)
  2. Live kitchen & orders (real-time subscriptions)
  3. QR customer ordering (public menu page, table QR codes, cart → DB)
  4. Waiter app (staff logins, table selection, order entry)
  5. Billing & payments (tax/discount, invoices, Stripe/cash)
  6. Inventory & reports (stock quantities, auto-deduct, sales aggregation/exports)
  7. Multi-restaurant onboarding
- Rationale: database + auth first because all later phases depend on it.

## Open questions & assumptions

- User has not yet approved which phase to start; Phase 1 was recommended.
- Assumption: Supabase will be the database/auth provider (mentioned as available in project).
- Assumption: payment provider will be Stripe (not yet confirmed by user).
- Tax/discount rules, currency, and invoice format not yet specified.
- Multi-tenant onboarding flow (self-service vs admin-created) not yet defined.
- Inventory model (ingredient-level vs item-level stock) not yet decided.