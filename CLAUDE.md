# Development Guide — Claude Code

## Stack: TanStack Start + Effect + BullMQ + PostgreSQL — self-hosted on a VPS with Docker Compose

> Use this file as the initial context in Claude Code.
> Everything runs in Docker containers: what is tested locally is exactly what runs on the VPS.
> No cloud-provider services (AWS, GCP, Azure) are required.
> The stack and infrastructure rules come from the Munch-Mate project; the product rules are specific to this ERP.

---

## Product context

Multi-tenant SaaS ERP for small businesses in Chile, built from three core modules that a business turns on according to what it does:

| Module | For | Examples |
| ------ | --- | -------- |
| **Inventory** (`inventory`) | Businesses that sell goods | Minimarkets, community supermarkets, botillerías, almacenes |
| **Cash register / POS** (`pos`) | Every business that charges customers in person | Retail checkout, charging a finished appointment |
| **Agenda** (`agenda`) | Businesses that sell time | Nail salons, gyms, medical and dental offices, barbers |

Supporting modules: **catalog** (products and services), **customers**, **purchasing** (suppliers and stock receipts), **users and roles**, **reports**. A minimarket uses catalog + inventory + POS; a nail salon uses catalog + agenda + POS (and optionally inventory for supplies); a gym uses agenda (classes and memberships) + POS.

The product definition, data model and roadmap detail live in `docs/PRODUCT.md`; the tasks of each phase live in `docs/tasks/phase-<n>.md`. Read both before working on a feature. When this file and `docs/PRODUCT.md` disagree, ask before coding.

### Tenancy

- **Business** (`businesses`) is the tenant: the company that pays for the system. A business has one or more **stores** (`stores`, "locales"/"sucursales"), each with its own address, timezone (default `America/Santiago`), cash registers, stock and agenda resources.
- **Tenant isolation**: every tenant table has `business_id`, and repositories always filter by it (it is the first parameter of every tenant-scoped repository method). Store-scoped tables (stock, registers, register sessions, sales, appointments, resources) also have `store_id`, and the store must belong to the business (composite foreign key `(business_id, store_id)`). Never trust a `businessId` or `storeId` sent by the client — take the business from the authenticated membership and check that the store belongs to it.
- **Tenant routes** live under `/api/businesses/:businessId/...` (store-scoped ones under `/api/businesses/:businessId/stores/:storeId/...`) and declare their tenant, role and module requirements in the route policy. Non-members get **404** `BUSINESS_NOT_FOUND` (never 403), so other tenants cannot be probed; members without the role get 403 `FORBIDDEN_ROLE`; a module the business has not turned on gives 403 `MODULE_DISABLED` (`details.module`); suspended businesses are read-only.
- **A business always has at least one owner.** Membership changes go through `MembersService` (transaction with a lock on the business row).

### Platform operator and onboarding

- **There is no public sign-up.** Only the **platform operator** (`users.is_platform_admin`, not a membership role) creates a business: from `/plataforma` or with `pnpm business:create <name> <owner-email> [--operator <email>]`. The business starts with one invitation for its first owner. The first operator is created with `pnpm platform:create <email>`.
- A new business starts **without stores and with no module on**: the owner creates the first store and picks modules in a welcome screen, so the operator never writes business data. **Only the owner** creates, edits and deactivates stores.
- **The owner manages their own team** from the back office: invites employees, gives them roles and stores, changes them and deactivates them. The operator does not manage a business's employees.
- Invitations are the only way an account is born: random, single-use, stored hashed, expire in 24 h and carry the business, roles and stores. Accepting one sets the password and verifies the email. An existing account that accepts an invitation only gains the membership. A pending invitation can be resent (new token, the old one stops working) or revoked.
- Platform routes live under `/api/platform/...` and require `is_platform_admin`. The operator creates, suspends and reactivates businesses and re-invites an owner; they **do not read a business's data** (sales, stock, customers, appointments).

### Tenant isolation in the database (row-level security)

The repository filter by `business_id` stays mandatory. Row-level security (RLS) is the second layer: a query that forgets the filter must not leak another business's rows.

- **Database roles**: `erp_owner` (owns the schema, runs migrations only), `erp_app` (api and workers: DML only, owns no table, **no `BYPASSRLS`**), `erp_platform` (platform module and the job that enumerates active businesses; its own connection pool; granted only on the tables it needs: `users`, `one_time_tokens`, `businesses`, `memberships`, `invitations`, insert on `audit_log`).
- **Every tenant table gets its policy in the same migration that creates it**:

```sql
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
```

- The business id is set **per transaction** with `set_config('app.business_id', $1, true)` through a single helper (`TenantDb.run`); tenant queries never run outside it. It comes from the verified membership, never from the request as such. `nullif` is required: on a pooled connection the setting goes back to `''`, not to `NULL`. Without a business id, tenant tables return **no rows**.
- **Global tables** without `business_id` (`users`, `sessions`, `one_time_tokens`) have no tenant policy. `businesses` is isolated by its `id`.
- **Before there is a business context**: to list their businesses, a signed-in user may read their own `memberships` and those `businesses` through `SELECT` policies on `app.user_id` (set the same way). An invitation link carries the business id and a secret (`<businessId>.<secret>`): the api looks the token hash up **inside that business**, in tenant context; with another id it finds nothing. There is **no `SECURITY DEFINER` function**, and the database verification may require that none exists.
- Workers and scheduled jobs carry `businessId` in the payload and go through `TenantDb.run` too.
- **New tables are closed by default**: `erp_app` receives no automatic privilege on tables, sequences or functions. Each migration grants exactly what is needed (by column when it matters).
- RLS isolates businesses, **not stores or roles**: those checks stay in the api.
- **Tests that run in CI from the first tenant table**: (1) every table with a `business_id` column has RLS enabled, forced and a policy; (2) a query without context returns zero rows; (3) in business A's context, B's rows cannot be read, changed or inserted; (4) `erp_app` has no `BYPASSRLS` and owns no table. These run as `erp_app` against real PostgreSQL.

### Roles

Memberships carry one or more roles, optionally limited to some stores (`store_ids`, empty = every store):

| Role | Spanish label | Can |
| ---- | ------------- | --- |
| `owner` | Dueño | Everything, including billing, members and module settings |
| `manager` | Administrador | Everything in their stores except members with `owner` and business settings; authorizes discounts and returns; enables customer credit and sets its limit |
| `cashier` | Cajero | Open/close their register session, sell, register payments (including account payments and appointment deposits), cash in/out; discounts and returns need `manager` authorization |
| `stock` | Bodega | Purchases, receipts, counts, waste, transfers |
| `reception` | Recepción | Book, move and cancel appointments for every resource of the store; charge them through POS if they also have `cashier` |
| `professional` | Profesional | See and manage **their own** agenda only (they are an agenda resource) |

Role checks live in `@app/utils` (`can(role, action)`) so the api enforces them and the web decides which buttons to show from the same rules.

### Domain rules that always apply

- **Money as integers** in CLP (no minor unit), always stored with `currency` (`CLP` for now). Never use floating point for amounts.
- **Prices include VAT (IVA 19 %)** as shown on the shelf. Each product has `taxRate` (19 or 0 for exempt items); net and tax are derived per line with `splitTax()` (`@app/utils`) and rounded once per document, never per unit. Additional taxes (ILA for alcoholic drinks, sugary drinks) are an open decision: see «Open decisions»; until then `taxRate` is only 19 or 0.
- **Quantities**: products are sold by `unit` or by weight/volume (`kg`, `l`); weighed quantities are stored as integers in grams/millilitres (`quantity` + `unit`), never as decimals. There are **no scale barcodes** (decided 2026-12-11): the person types the weight or quantity in the product's unit (`parseQuantity()` / `formatQuantity()` in `@app/utils`).
- **Unique names within a business**: categories, products (within their category), services, resources and suppliers cannot repeat (409 `*_NAME_TAKEN`), compared with `nameKey()` / `isNameTaken()` (`@app/utils`: case, accents and extra spaces ignored; **ñ is a different letter from n**, so the database's `unaccent` must not be used to reproduce this key). Barcodes are unique per business (409 `BARCODE_TAKEN`). An item may always keep its own name when edited.
- **Alphabetical order puts ñ in its place** (after n, before o): lists sort by a generated `sort_key` column (`replace(name_key, 'ñ', E'n\x7F')` with `COLLATE "C"`), never by `name_key` or by an ICU collation. Indexes and pagination cursors use `(sort_key, id)`; the web keeps the api's order (phase 2 design, D10).
- **Chilean identifiers**: RUT of businesses, customers and suppliers is validated and stored normalized with `normalizeRut()` (`12345678-5`, 400 `INVALID_RUT`, check digit verified) and shown with `formatRut()` (`12.345.678-5`). Phones are stored with `normalizePhone()` (`+56912345678`, 400 `INVALID_PHONE`) and shown with `formatPhone()`. **Only Chilean phone numbers** are accepted for now (a known limitation for foreign customers).
- **Free text is cleaned before validation** with `cleanLine` (names, labels, addresses: one space between words, no line breaks) or `cleanText` (notes, descriptions, reasons: keeps line breaks, at most one blank line). Both strip invisible characters (this splits some compound emoji, which is accepted). Use them on every new text field; never on passwords.
- **Business dates** (cash close, reports, the agenda day) are calendar days in the **store** timezone. Timestamps are stored as `timestamptz` (UTC). Report dates must be real days (400 `INVALID_DATE`) and not in the future (400 `FUTURE_DATE`).
- **State changes go through state machines** in `@app/utils` (`checkTransition` / `nextStatuses`), shared by the api (enforcement, 409 on an invalid transition) and the web (which buttons to show), and are recorded with who and when. Transitions use a conditional update on the current status/revision, so two people cannot apply conflicting changes (409 `*_CHANGED`).
- **Reasons are mandatory** for anything that undoes money or stock: voiding a sale, a return, a cash withdrawal, a stock adjustment, waste, refunding a deposit, cancelling an appointment by staff (400 `REASON_REQUIRED`).
- **Personal data (Ley 21.719)**: customers can be exported and deleted; health data (medical offices) is sensitive data. The agenda stores **no clinical records**: an appointment has only the service, the time and an optional administrative note. Clinical notes are out of scope until decided otherwise. A customer with an outstanding account balance or a held deposit cannot be deleted (409 `CUSTOMER_HAS_BALANCE`); once settled, deleting anonymizes the personal data and keeps the ledger rows.

### Audit log

It must always be possible to answer **who did what, when, and who authorized it**.

- One table, `audit_log`: `business_id`, `store_id` (nullable), `acting_store_id` (nullable: the change was made with an active cashier, on a device of that store), `at`, `actor_user_id`, `actor_name`, `authorized_by_user_id` and `authorized_by_name` (nullable), `action` (stable code, e.g. `sale.voided`), `entity`, `entity_id`, `before` / `after` (`jsonb`), `reason`, `request_id`. Names are copied so history survives later changes. `business_id` is null only for platform events that belong to no business.
- **Insert-only**: `erp_app` has `SELECT` and `INSERT` only, and a trigger rejects `UPDATE` and `DELETE`.
- Written with an explicit `AuditService.record` **in the same transaction** as the change: if the change rolls back, so does the record, and a change is never saved without it.
- With an active cashier the actor is **the cashier who entered the PIN**, not the person who signed in on the device, and `acting_store_id` is set.
- **What is recorded**: business creation, suspension and reactivation; the business logo; categories, catalog items, barcodes, photos and store prices; invitations, members, roles, store access and PIN changes; stores, settings and module switches; prices; stock counts, adjustments, waste and transfers; register opening, cash movements and closing; sale voids and returns; **every discount** (cashier and authorizer); **customer credit** (limit changes, charges, account payments, adjustments); **deposits** (taken, applied, refunded, forfeited); appointment cancellations and no-shows.
- Ledgers (`stock_movements`, `cash_movements`, `customer_account_movements`) keep their own author; the audit log does not replace them.
- `before` / `after` are **allow-listed fields** per entity. Never passwords, PINs, tokens or card data, and **no customer personal data** (name, phone, email, RUT): reference the id and record only which fields changed, so deleting a customer does not require rewriting history.
- **Who reads it**: `owner` the whole business; `manager` the entries of their stores. Entries without a store are visible to `owner` only.

### Catalog

- `catalog_items` with `kind`: `product` (has stock, barcode, unit) or `service` (has `durationMinutes`, `bufferBeforeMinutes` and `bufferAfterMinutes`, `requiresDeposit`, no stock). The kind never changes; the unit may change until the first stock movement. Both have `price` (VAT included), `taxRate`, category, `active`. A service may have `price = null` ("a cotizar", e.g. a tattoo): the appointment must then have a quoted price before it can be completed (409 `PRICE_REQUIRED`). Products always have a price.
- Products: `sku` (optional, unique per business, uppercase), `barcodes[]` (EAN-8, EAN-13, and UPC-A and UPC-E stored as EAN-13, check digit verified with `isValidBarcode()` / `normalizeBarcode()`; a product may have several), `unit` (`unit` | `kg` | `l`), `minStock`, `cost` (net per sales unit; typed by hand and optional until Purchasing recalculates it as a weighted average), `tracksExpiry` (default false, see Inventory), `restricted_sale` (column only, always false and not in the api until open decision 4 is settled). A scanned code that matches no barcode is also looked up as an exact `sku` (in-house codes). An EAN-13 starting with `2` is an ordinary code (no scale barcodes).
- **Barcode entry**: typed, a scanner acting as a keyboard, or the **phone camera** with a wide reading area (one shared web component; the library is chosen in T2.6). The page sends `Permissions-Policy: camera=(self)`.
- **Prices per store** are optional overrides (`store_prices`); without one, the catalog price applies. Every price change (catalog price, tax rate, cost, store price set or removed) is also written to `price_history`, insert-only, in the same transaction: it feeds the accounting export of phase 7; the audit log does not replace it.
- **Who changes the catalog**: `owner` and `manager` whose membership covers every store; a `manager` limited to some stores only sets the prices of those stores. All roles see the catalog; `cost` is only sent to `owner`, `manager` and `stock`. These writes are **also open to an active cashier** with those roles (decided 2026-12-11, accepted risk): store prices only for the device's store.
- **Photos**: at most one per item; without one the web shows a default image, never an empty space. A replaced or removed photo is deleted; a deactivated item keeps it. Items and categories are only deactivated, never deleted.
- Promotions (percent, special price, "lleva 3 paga 2") are a later phase.

### Inventory

- **Stock is per store and per product** (`stock_levels`: `business_id`, `store_id`, `item_id`, `quantity`). It may go negative (a sale is never blocked because the system count is wrong) unless the store setting `blockSaleWithoutStock` is on (409 `OUT_OF_STOCK`).
- **Stock only changes through movements** (`stock_movements`): `purchase`, `sale`, `sale_return`, `sale_void`, `count` (physical count, sets the quantity and records the difference), `adjustment`, `waste` ("merma", reason required), `transfer_out` / `transfer_in` (between stores of the same business), `service_consumption` (supplies used by an appointment). Every movement stores signed `delta`, `quantityAfter`, `unitCost` snapshot, the source document id (`saleId`, `receiptId`, `transferId`, `appointmentId`) and `byUserId`/`byName`. It is written **in the same transaction** as the stock change, which is always an atomic `UPDATE ... SET quantity = quantity + $delta RETURNING quantity`.
- **Transfers** are two-step: sent (stock leaves the origin) and received (stock enters the destination; differences recorded as `adjustment` with a reason).
- **Low stock**: `quantity <= minStock` raises an alert to owner/manager/stock (push + panel badge, once per crossing, like Munch-Mate's `worsenedStock`). A **shopping list** suggests quantities from `minStock`, target stock and the average daily sales of the last N days.
- **Service consumption** (optional): a service may have a recipe of products (e.g. nail polish, gel). Completing an appointment deducts it; reopening gives it back exactly.
- **Expiry by lot**: the data is captured from the first purchasing phase; the features that use it come later. Products have `tracksExpiry`, and every receipt line stores its own `expiresOn` (`date`, nullable), because two receipts of the same product may expire on different days, so the date never lives on the product. Expiry alerts, stock per lot and consumption order (first expired, first out) are a later phase; design `stock_movements` so a `lotId` can be added without rewriting history.

### Cash register / POS

- **Registers** (`registers`, "cajas") belong to a store. Selling requires an **open register session** (`register_sessions`) owned by the cashier selling (409 `REGISTER_NOT_OPEN`). One open session per register (unique partial index) and one open session per cashier.
- **Opening** records the opening cash ("fondo"). **Closing** ("arqueo") records the counted amount per method; the system computes the expected amount and stores the difference ("sobrante"/"faltante"). Expected cash = opening + cash sales − cash change given − returns paid in cash ± cash movements. For the other methods the expected amount adds up the sale payments, account payments and deposits received in that session, minus the refunds by that method. `on_account` and `deposit` sale payments bring no money into the session and are reported apart. If there is a difference, a reason is mandatory. A closed session is immutable; corrections are new documents.
- **Cash movements** during a session (`cash_movements`, insert-only): `cash_in` / `cash_out` (withdrawal to the safe, paying a supplier in cash) with a reason. Cash received or returned outside a sale (account payments, deposits) also creates a cash movement linked to its source, so it is counted exactly once.
- **Sales** (`sales`): the client sends only item ids, quantities (or a scanned barcode) and payments; **the server computes every price and total** from current data. Lines are **price snapshots** (name, unit price, tax rate, cost at sale time). Sale creation is **idempotent per `clientSaleId`** (UUID generated by the browser): a retried submission returns the same sale.
- **Payments**: one or more per sale (`cash`, `debit`, `credit` (credit card), `transfer`, `other`, `on_account` (fiado), `deposit` (an appointment deposit being applied)), the sum must equal the total (400 `PAYMENT_MISMATCH`). Cash may exceed the total; the change is computed by the server. Card payments store only the method and an optional authorization code — **never card numbers**.
- **Cash rounding (Ley 20.956)**: when everything paid at that moment is cash (an applied deposit does not count; any electronic or `on_account` part disables rounding), the amount still due is rounded to the nearest $10 (1–5 down, 6–9 up) with `roundCashTotal()` (`@app/utils`); the rounding is stored as its own field and reported apart. Electronic payments are never rounded.
- **Voids and returns**: voiding a sale (same session, `manager` approval or own sale within N minutes, configurable) reverses stock with `sale_void`, reverses its `on_account` charge with a new ledger movement and sets an applied deposit back to `held`. If reversing the charge would leave the account balance below zero, the void is refused (409 `ACCOUNT_ALREADY_PAID`) and it is handled as a return. A sale from an earlier session is not voided: it gets a `sale_return` document with the lines returned and the refund method, counted in the **current** session; a closed session never changes. A full reversal is a return of every line. Each returned line says whether it goes back to stock (`restocked`; only then is there a `sale_return` movement, so damaged goods do not). The refund method is independent of how the sale was paid. Voids and returns need a reason.
- **Documents**: until SII integration is decided, every sale prints an **internal receipt** ("Comprobante interno, no válido como boleta"). The model keeps `documentType` and `folio` fields so electronic boletas/facturas can be added (see «Open decisions»).
- **Barcode scanners** act as keyboards: the POS input keeps focus, a scan is a fast burst ending in Enter. The POS is mobile-first but must also work on a desktop with a scanner and a receipt printer (browser print, 58/80 mm, `lib/print.ts`).
- **Customers on a sale** are optional (anonymous sales are the norm); with a customer, the sale shows in their history.

### Discounts

- A discount is per sale line (`discountAmount`, integer CLP, from 0 up to the line amount; 400 `INVALID_DISCOUNT`). It is the only price input the client may send; the server applies it to its own price, and net and tax are derived after it.
- A cashier may enter a discount, but a sale with any discount needs the authorization of a member with permission `can(role, 'pos.discount.authorize')` (`owner`, `manager`) for that store (403 `DISCOUNT_NOT_AUTHORIZED`). On a shared POS device the authorizer enters their PIN (same lockout rules); the server verifies it, the browser never asserts who authorized. An operator who already has the permission authorizes their own sale.
- The sale stores `discountAuthorizedById` and `discountAuthorizedByName`, apart from the cashier, who still owns the sale. A discounted sale can never be saved without them. Discounts appear in the cash close and in reports by cashier and authorizer.

### Customer credit (fiado)

- Credit is enabled per customer with `creditLimit` (integer CLP; `null` = not enabled, 409 `CREDIT_NOT_ENABLED`), set by `owner` or `manager`. A name is enough to register a credit customer: RUT and phone are optional, so the search shows the phone to tell apart people with the same name.
- **The balance is never stored.** `customer_account_movements` is an insert-only ledger of `charge` and `payment` rows; balance = Σ charges − Σ payments. The debt belongs to the business, not to a store: a customer may buy on credit in one store and pay in another.
- An `on_account` sale payment needs a customer and creates a `charge` in the sale transaction. It may be combined with other payments. `balance + charge <= creditLimit` is enforced with a lock on the customer row (409 `CREDIT_LIMIT_EXCEEDED`), so two registers cannot exceed the limit together.
- An **account payment** ("abono") goes to the account as a whole, not to one sale. It needs an open register session, records the method, cannot exceed the balance (400 `PAYMENT_EXCEEDS_BALANCE`), and is idempotent per client-generated id. In cash it also creates a linked `cash_in`.
- A return of a credit sale may use the refund method `account_adjustment`: it creates a `payment` movement linked to the `sale_return` (no money moves), limited to the outstanding balance; any remainder is refunded with another method.

### Agenda

- **Resources** (`resources`, store-scoped): `kind` = `person` (a professional, linked to a member with the `professional` role) | `room` | `equipment`. Each has a **weekly schedule** (7 days, Monday first, up to N ranges per day, `HH:MM` in the store timezone) plus **exceptions** (time off, holidays, extra hours). Store opening hours bound every resource.
- **Services** (catalog items of kind `service`) say which resources can perform them (`service_resources`) and their duration and buffers.
- **Appointments** (`appointments`): store, service, resource, `startsAt`/`endsAt` (`timestamptz`), customer (name + phone required, email optional; a customer registered only for credit gets a phone when first booked), `source` (`staff` | `online`), `status`, price snapshot. **No double booking**: a PostgreSQL exclusion constraint (`btree_gist`, `tstzrange(starts_at, ends_at + buffer)` with `&&` per `resource_id`, excluding cancelled/no-show) makes overlapping appointments impossible even under concurrency (409 `SLOT_TAKEN`). Never check overlaps only in application code.
- **Appointment state machine**: `booked` → `confirmed` → `checked_in` → `completed`; `booked`/`confirmed` → `cancelled` (reason; customer cancellations read "Cancelado por el cliente") or `no_show`. `completed` creates (or links) a pending charge in POS; an appointment is **paid only through a POS sale** (`appointments.saleId`), never with a separate payment flow. A held deposit is applied as a `deposit` payment of that sale.
- **Availability** (`availableSlots()` in `@app/utils`, pure and unit-tested): schedule ∩ store hours − exceptions − existing appointments − buffers, in slots of the service duration, in the store timezone (watch DST changes in Chile).
- **Multi-session work** (`appointment_projects`, e.g. a tattoo in several sittings): customer, one `person` resource, title, optional `quotedTotal`, status `in_progress` → `completed` | `cancelled`. Its sessions are ordinary appointments with `projectId`, under the same availability and double-booking rules; their customer and resource must match the project. Cancelling a project does not silently cancel sessions or resolve deposits: staff resolve each one.
- **Deposits** ("señas", `appointment_deposits`): belong to an appointment or to a project (at least one, `CHECK`), with amount, method, the register session that received it and who took it. Taking a deposit is **not a sale**; it needs an open register session and is idempotent per client-generated id. In cash it creates a linked `cash_in`.
  - Status: `held` → `applied` (used as payment in a POS sale, `appliedSaleId`) | `refunded` (reason; in cash it creates a linked `cash_out`) | `forfeited` (the business keeps it, no new money movement). Whether a no-show or a cancellation forfeits or refunds is decided by staff each time, never automatically. `applied` goes back to `held` only when that sale is voided.
  - A deposit is applied whole, to one sale of the same customer, and cannot exceed what that sale still has to be paid.
- **Group classes** (gyms, workshops): a `class_session` is a time block on a resource with `capacity`; bookings are `class_bookings` and the capacity is enforced with a conditional insert (409 `CLASS_FULL`). **Gym memberships** (`membership_plans` and `customer_memberships`: plan with validity and optional number of classes; `memberships` is already the business members table) are sold through POS and consumed by class bookings. Classes and memberships are a later phase than individual appointments.
- **Online booking**: public page per store by slug (`/agenda/:storeSlug`) showing services and free slots; booking needs name + phone, is idempotent per `clientBookingId`, and is managed by the customer only with an access token (HMAC, sent in request bodies, never in URLs — same pattern as Munch-Mate's order tracking). Rate limited per IP and per phone. Services with `requiresDeposit` cannot be booked online while there is no online payment gateway (see «Open decisions»): the page asks the customer to contact the store.
- **Reminders**: email (and later WhatsApp/SMS) reminders N hours before, enqueued as BullMQ jobs with deterministic ids (`reminder-<appointmentId>-<kind>`) and re-checked against the current status before sending.

### Purchasing

- **Suppliers** (`suppliers`, business-scoped, RUT optional but validated when present).
- **Stock receipts** (`stock_receipts`): supplier, store, document reference (factura/guía number), lines with quantity, unit cost (net) and optional `expiresOn`. Confirming a receipt adds stock with `purchase` movements and updates the product's **weighted average cost** (`weightedAverageCost()` in `@app/utils`) in the same transaction. A confirmed receipt is immutable; corrections are adjustments.
- Purchase orders to suppliers are a later phase.

### Reports

- Cash close per session and per day; sales per day/product/category/payment method/cashier; gross margin (sale price − cost snapshot); inventory valuation at average cost; low stock; agenda occupancy and no-shows per resource. Discounts by cashier and authorizer; customer account balances and movements; deposits by status. Voided sales are counted but never summed.
- CSV export for Excel in Spanish (`;`, UTF-8 BOM, amounts as integers, local times; text starting with `= + - @` prefixed with `'` against CSV injection).

### Open decisions

Ask before implementing anything that depends on these:

1. **SII electronic documents** (boleta/factura electrónica): build our own integration or use a provider; until then, internal receipts only.
2. **Offline POS**: whether sales must keep working without internet (queue in the browser, sync later). The idempotent `clientSaleId` is designed to allow it.
3. **Additional taxes** (ILA, sugary drinks) on product prices and reports. Phase 2 (2026-12-11): only IVA 19 % or exempt for now; decide before selling to botillerías (T4.0).
4. **Alcohol sale rules** for botillerías (municipal hours). Phase 2 (2026-12-11) already creates `catalog_items.restricted_sale` (default false, unused, not in the api); the rules that use it are decided in T4.0.
5. **Plans and billing** of the SaaS (which modules per plan).
6. **Online payment gateway** (Transbank Webpay, Mercado Pago), e.g. to charge deposits in online booking. Not in scope: do not design tables for it yet.
7. **Desktop POS app** (Electron: printer, scanner, cash drawer). Until decided, the POS is the web app.
8. **Two-factor authentication** for the platform operator and owners. **Deferred** by the product owner (2026-11-30): it is not part of Phase 1, so do not design or implement it until they ask.
9. **Deposits and projects**: splitting one deposit across several sales, and whether a project is charged per session or on completion. Decide before Phase 6.
10. **Cash rounding on account payments and deposits** paid in cash. Until decided, the exact amount is recorded. Decide before Phase 4.
11. **Audit log retention**: how long entries are kept. Until decided, nothing is deleted.

---

## Final stack

```
Frontend    : TanStack Start with Vite and Nitro
API Core    : Effect + Express — REST + Socket.IO gateway (no separate BFF)
Async Jobs  : BullMQ on Valkey (Redis-compatible) — dedicated workers app
Real-time   : Socket.IO + @socket.io/redis-adapter (workers emit via @socket.io/redis-emitter)
Database    : PostgreSQL in Docker
Files       : Garage (S3-compatible object storage) — accessed with @aws-sdk/client-s3
Proxy / TLS : Caddy (automatic HTTPS with Let's Encrypt)
Secrets     : .env files on the server, versioned encrypted with SOPS + age
Email       : SMTP via nodemailer (Mailpit in dev, any SMTP provider in prod)
Deploy      : Docker Compose on a single VPS, images published to a container registry
Language    : TypeScript across all layers
```

### Containers

| Service    | Image                         | Exposed publicly            | Notes                                          |
| ---------- | ----------------------------- | --------------------------- | ---------------------------------------------- |
| `caddy`    | `caddy:2.11.7-alpine`         | **Yes** (80, 443)           | Only container with published ports in prod    |
| `web`      | built from `apps/web`         | No (via Caddy)              | Nitro server on :3000, liveness at `/healthz`  |
| `api`      | built from `apps/api`         | No (via Caddy)              | Express on :3000, global prefix `/api`         |
| `workers`  | built from `apps/workers`     | No                          | Consumes all BullMQ queues; internal `GET /health` on :3001 |
| `postgres` | `postgres:18.7-alpine`        | No                          | Roles `erp_owner`, `erp_app`, `erp_platform` (row-level security) |
| `valkey`   | `valkey/valkey:8.1.10-alpine` | No                          | Queues, Socket.IO pub/sub, rate limiting, cache |
| `garage`   | `dxflrs/garage:v2.4.1`        | Via Caddy (`s3.` subdomain) | Only for presigned URLs                        |
| `mailpit`  | `axllent/mailpit:v1.31.4`     | Dev only                    | Catches all outgoing email locally             |

When bumping an image version, update it in `compose.yaml` **and** in the Testcontainers tests (they pin the same images). The VPS may be **arm64**: CI publishes `api`, `workers` and `web` for `linux/amd64` and `linux/arm64`, and every third-party image must publish arm64 too (`docker buildx imagetools inspect <image>:<tag>`).

### Toolchain — versions and known gotchas

- **Bun `1.4.5`** as runtime, package manager (Bun workspaces) and test runner (`bun:test`) across `packages/*`, `apps/api` and `apps/workers`. Scripts pass `--no-env-file` so the root `.env` never leaks owner/superuser variables into app or test processes (`loadEnvFile` copies only each role's allow-listed keys).
- **Pure ESM** (`"type": "module"`) across all packages and apps — no CommonJS compilation or `ts-jest`.
- **TypeScript `~6.0`** with `moduleResolution: "Bundler"`. TS 6 requires an explicit `rootDir` when `outDir` is set.
- **Validation**: unified on **Zod 4** in `@app/utils` (`schemas.ts`, with `z.config({ jitless: true })` so the web CSP never triggers `new Function`), shared between API (`parseBody` / `parseBodyEffect`) and web forms (`apps/web/app/lib/validation.ts`).
- **Database**: **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) over `pg`, attached to the same `PoolClient` inside `TenantDb` / `PlatformDb` RLS transactions (`tx.db`). `unwrapDrizzleError` strips `DrizzleQueryError` wrappers before logging so SQL parameters never leak.
- **Effect v4 (`effect@4.1.7`)**: domain services, repositories/infra (`Context.Service` + `Layer`), typed `Data.TaggedError` errors (`ApiError`, `DatabaseError`, `OperatorError`, `EmailDeliveryError`) and `Effect.gen` / `Effect.fn` in both `apps/api` and `apps/workers`.
- **Trusted dependencies**: `argon2` and `@parcel/watcher` are listed in `trustedDependencies` in root `package.json`.
- **BullMQ 6** no longer exposes `worker.client`; health checks use their own ioredis connection.
- ioredis `quit()` never resolves while Valkey is unreachable: shutdown code must `disconnect()` when the client is not `ready`.
- **Windows**: Git Bash rewrites absolute paths passed to containers — shell scripts export `MSYS_NO_PATHCONV=1`; Docker Desktop can hang on IPv6 (`::1`), so local tooling forces IPv4 (`dns.setDefaultResultOrder("ipv4first")`, `curl -4`).
- **Ports 80/443 must be free** for `bun run stack:up`.

---

## Monorepo structure

```
/
├── apps/
│   ├── web/                  # TanStack Start frontend (back office, POS, agenda, public booking)
│   ├── api/                  # Effect + Express — REST + WebSocket gateway
│   └── workers/              # Effect — BullMQ processors
├── packages/
│   ├── types/                # Shared types, DTOs, job payloads, WS event names
│   └── utils/                # Pure rules shared by api and web (money, tax, RUT, barcodes, state machines, availability); own unit tests
├── docs/
│   └── PRODUCT.md            # Product definition, data model, roadmap
├── infra/
│   ├── caddy/Caddyfile
│   ├── docker/               # backend.Dockerfile (api + workers, ARG APP), web.Dockerfile
│   ├── garage/garage.toml
│   ├── postgres/init/        # First boot: roles erp_owner / erp_app / erp_platform, default privileges, extensions
│   └── scripts/              # env-init, garage-init, smoke, backup, restore (deploy: not written yet), lib, sql/
├── .github/workflows/ci.yml  # Tests on every push/PR; images to GHCR from main
├── compose.yaml              # Base: all services except Mailpit
├── compose.dev.yaml          # Dev overrides: ports on 127.0.0.1, mailpit
├── compose.prod.yaml         # Prod overrides: restart policies, log rotation, Caddy ports
├── compose.local.yaml        # Local release gate only: Mailpit for outgoing email (never on the VPS)
├── .env.example              # Every variable documented, no real values
├── CLAUDE.md                 # This file
└── package.json              # Bun workspaces
```

API modules live in `apps/api/src/modules/<module>/` (`catalog`, `inventory`, `pos`, `agenda`, `customers`, `purchasing`, `members`, `reports`, `auth`, `platform`, `audit`), each with its controller, Effect service, Drizzle repository and tests. A module never reads another module's tables directly: it calls that module's service.

Package manager: **Bun workspaces**. Always install dependencies with `bun add` from the root or with `--cwd` for the corresponding workspace.

---

## General rules — always follow

- All code in **strict TypeScript** (`strict: true` in tsconfig).
- **Never** hardcode secrets, connection URLs, or API keys — always via environment variables.
- Never commit a plaintext `.env` file. Only `.env.example` and SOPS-encrypted files (`*.enc.env`) go to git.
- All endpoints must have **input validation** via shared Zod schemas in `@app/utils` (strict objects on the API via `parseBody`, reused by web forms).
- Explicit error handling in every layer — never an empty `catch(e) {}`.
- Structured JSON logs using **pino**, written to stdout — never `console.log`. Never log customer personal data, payment details or tokens.
- Every module must have at least **unit tests** covering business logic.
- Every service must handle `SIGTERM` gracefully (close HTTP server, BullMQ workers and DB connections).
- Business rules that both the api and the web need (prices, taxes, rounding, availability, state machines, permissions) live in `@app/utils` as pure functions, never re-implemented on one side.

---

## API Core — Effect and Express

### Responsibilities

- Authentication: sessions in httpOnly cookies (see below)
- Business and domain logic
- PostgreSQL queries through repositories
- Enqueue async jobs in BullMQ
- Real-time events through the Socket.IO gateway
- Rate limiting per route and IP with counters shared across replicas in Valkey

### Authentication

Web and api share the same origin (Caddy routes `/api/*`), using **Better Auth** (`apps/api/src/modules/auth/better-auth.ts` + `better-auth/react` in `apps/web/app/lib/auth-client.ts`) backed by Drizzle ORM on PostgreSQL (`users`, `sessions`, `accounts`, `verifications`).

- **Sessions**: opaque server-side tokens in `sessions` with a signed `HttpOnly; SameSite=Lax; Path=/` cookie (`__Secure-better-auth.session_token` over HTTPS, no `Domain`), 7-day rolling expiry refreshed every 24 h. Logout, password change and account deactivation revoke access server-side immediately.
- **No public sign-up (`disableSignUp: true`)**: only four Better Auth endpoints are mounted (`/api/auth/sign-in/email`, `/api/auth/sign-out`, `/api/auth/get-session`, `/api/auth/change-password`), behind the ERP's `Origin`, JSON, Valkey rate-limit and `ACCOUNT_REQUIRED` guards. `GET /api/auth/me` enriches the Better Auth session with `memberships` and `acting`.
- **Never** put tokens in `localStorage`, response bodies or URLs.
- **CSRF**: `advanced.disableOriginCheck: false` in Better Auth (even under `NODE_ENV=test`) plus `assertSameOrigin` sharing the same `APP_URL` trusted-origin source on every state-changing request (`POST/PUT/PATCH/DELETE`).
- **Socket.IO** authenticates from the same cookie in the handshake.
- **Passwords**: at least **15 characters**, no composition rules, checked against a list of common passwords. Hashed with **argon2id** (`argon2` package, listed in `trustedDependencies`) and stored in `accounts` (`provider_id = 'credential'`).
- **Invitations** are the only sign-up (see «Platform operator and onboarding») and verify the email. Invitation and password-reset tokens are random, single-use, stored hashed, expire in 24 h, and are delivered through the `email` queue.
- **Shared POS devices**: a store computer may stay signed in while several cashiers use it. Switching cashier uses a short **PIN** per member and store (hashed with argon2id, 5 attempts then lockout) that changes the active cashier of the device session; it never replaces the account password for anything else. While a cashier is active, **the whole session has only that cashier's permissions**, in that business and store, until someone else enters their PIN (the person who signed in needs theirs too). **Managing the business requires the account, never a PIN** (rule D5, tightened on 2026-12-03): with a cashier active, even an owner, invitations (create, resend, revoke), member changes (including resetting a PIN), the business, its stores and its modules can only be read (403 `ACCOUNT_REQUIRED`); to change them the person signs out and signs in with email and password. Those routes declare `account: true` in their policy, and `changeNeedsAccount()` (`@app/utils`) tells the web which actions to close. A new route that writes is closed to a PIN cashier unless it is a deliberate exception (`apps/api/test/account-routes.spec.ts`): switching cashier and the catalog writes (categories, items, photos, store prices; decided 2026-12-11) are the exceptions. Reading the team, invitations and audit log also requires the account (2026-12-09). A PIN has 4 to 6 digits, not all equal nor consecutive. After 5 failed attempts it stays locked until someone with `members.manage`, signed in with their account, resets it or its owner sets a new one signed in with their password.
- Login, invitation, PIN and password-reset endpoints have stricter rate limits than the rest of the API.

### Bootstrap

Use `createApi()` in `apps/api/src/app.ts` for production and integration tests. Its Effect layer owns the PostgreSQL pool, Valkey connections, Socket.IO server, BullMQ queues and scheduler. `services.ts` wires the domain services and controllers. Disposing the runtime releases its resources in reverse acquisition order.

### PostgreSQL connection

The API connects as `erp_app` (`DATABASE_URL`), with a separate small pool as `erp_platform` (`DATABASE_URL_PLATFORM`) used only by the platform module and the business enumerator. SQL migrations live in `apps/api/src/infra/database/migrations/` and run as `erp_owner` (`DATABASE_URL_MIGRATIONS`) in a one-off `migrate` step before the api starts (`pnpm db:migrate`; in Compose, a service the api depends on). The api process never holds the owner credential. Repository methods accept the open transaction when several writes must commit together (a sale, its payments, its stock movements and its register totals always commit together). Lock a shared parent row when a decision depends on several rows (e.g. the register session when closing it, the business row when changing owners).

### Route registration

- Controllers register Express routes under `/api` through `http/routes.ts` and return `Effect.gen` programs. Declare tenant, store, role and module requirements in each route policy and validate inputs with shared Zod schemas from `@app/utils` via `parseBody`.
- Requests pass through origin and content-type checks (state-changing methods only), rate limits and session checks in that order, so a request rejected by the first ones is never counted and another site cannot spend the limits of a shared IP. Request bodies are JSON, except routes declared as image (`body: 'image'`: raw JPEG, PNG or WebP, checked before the body is read). Mark public routes explicitly with `public: true`. Use `limit` for stricter policies than the default 300 requests per minute per IP and route.
- Return errors with a stable code and a Spanish message via `apiError()`. The HTTP error handler normalizes responses to `{ statusCode, code, message, details? }`. Clients branch on the code.
- Validate environment variables at startup. `GET /api/health` returns 200 when PostgreSQL and Valkey are reachable.

---

## Web with TanStack Start

- Public pages (home, online booking) render on the server. Back office, POS and agenda screens render on the client. See `apps/web/AGENTS.md` for route conventions.
- **UI**: Tailwind CSS v4 + shadcn/ui (`components/ui/*`, added with the shadcn CLI). Theme tokens in `app/styles/globals.css`; change the brand by editing `--primary` and `--ring`. System font. Light mode only for now.
- **Text in Spanish (Chile)**, routes in Spanish (`/ingresar`, `/invitacion`, `/caja`, `/inventario`, `/agenda`, `/plataforma`, …). Amounts formatted as `$12.990` (`formatClp()`), dates and times in the store timezone.
- **Item and logo images**: without one, show a local default image (never an empty space).
- **POS screen**: keyboard and scanner first (focus always returns to the search/scan input, shortcuts for quantity, payment and new sale), large touch targets for tablets, works at 1024×768 and on phones.
- **API access through `lib/api.ts` and `lib/auth-client.ts`** (same-origin `/api/...`): `authClient` (`better-auth/react`) handles sign-in, sign-out (reloading to `/ingresar` to clear in-memory state) and password change; `api.request` handles domain endpoints with typed `ApiError` and notifies `AuthProvider` on 401 `UNAUTHENTICATED` or 403 `CASHIER_SWITCH_REQUIRED`. Show the api's `message` to users; branch on `code`.
- **Sessions are checked client-side** (`AuthProvider` → `/api/auth/me`). Protected areas render a skeleton, then redirect to `/ingresar?next=…`; `next` goes through `lib/safe-next.ts` (open-redirect protection).
- Forms: react-hook-form + Zod schemas in `lib/validation.ts` reusing shared constants and rules from `@app/utils`.
- No global state library; React context for auth and the current business/store, small hooks (`hooks/`) for data.
- Tests: **vitest** for pure logic in `lib/`; **Playwright** (`bun run test:web`) for user flows against the local prod stack.
- The Phase 1 screens (sign-in, invitation, password recovery, platform, team, account, settings, audit), the catalog and home use the api. POS, inventory, agenda and customers are still a **UI template with demo data** (`app/lib/demo/`); `apps/web/AGENTS.md` says how to build on it. Each phase connects its screens and removes the demo data it replaces.

---

## Real-time — Socket.IO

```
Client ──(wss://domain/socket.io)──► Caddy ──► api (Socket.IO gateway)
                                                  │
                                                  ▼
                                          Valkey pub/sub (redis-adapter)
                                                  ▲
workers ──(@socket.io/redis-emitter)──────────────┘
```

- Same origin as the app. The adapter **rejects handshakes whose `Origin` is not `APP_URL`** (cross-site WebSocket hijacking).
- Staff join `store:<storeId>` via `store.subscribe` (membership and store access checked like the REST guard). Professionals receive only events of their own agenda.
- Emit with `RealtimeService`; never store socket IDs in the database. Events (names and payloads in `packages/types`): `stock.updated`, `stock.low`, `sale.created`, `register.updated`, `appointment.created`, `appointment.updated`.
- Workers never import the gateway: they emit through `@socket.io/redis-emitter` on the same Valkey.

---

## Async Jobs — BullMQ

| Job                         | Queue      | Processor                        |
| --------------------------- | ---------- | -------------------------------- |
| Email sending               | `email`    | `EmailProcessor`                 |
| PDF generation (receipts, cash close, reports) | `pdf` | `PdfProcessor`     |
| Notifications (push, appointment reminders) | `notif` | `NotifProcessor`      |
| Scheduled jobs (api)        | `schedule` | `ScheduleProcessor` (in the api) |

- All processors run in the single `workers` container. The api's own repeating jobs (`schedule` queue: reminders due, low-stock digest, data retention) are consumed by the api because they need its domain services; whatever they send still goes through the workers' queues.
- Use `QueueService` in the API to enqueue jobs with retry and retention policies. Pass a deterministic `jobId` when duplicate requests must enqueue only one job.
- **Idempotency**: every processor must tolerate the same job twice. Use deterministic `jobId`s and check state before side effects.
- Every job has `attempts` + exponential `backoff`. Failed jobs stay in the `failed` set; never delete them automatically.
- Job payload types live in `packages/types`; payloads carry IDs, not whole documents (exceptions: email jobs carry the rendered data; PDF jobs carry the immutable snapshot to print). Never log email or receipt payloads.
- PDFs are generated with a lightweight library (`pdfkit` or `@react-pdf/renderer`) — **no headless browser** — and uploaded to Garage.
- Graceful shutdown: on `SIGTERM`, let in-flight jobs finish (`worker.close()`), then disconnect.

---

## Valkey (Redis-compatible)

- Start with `--appendonly yes --maxmemory-policy noeviction`. **BullMQ requires `noeviction`**.
- One instance shared by BullMQ, the Socket.IO adapter, rate limiting and cache, with key prefixes (`bull:`, `socket.io#`, `throttle:`, `cache:`).
- Password via `--requirepass ${VALKEY_PASSWORD}`; never exposed outside the Docker network in prod.

---

## PostgreSQL

- Keep migrations append-only. Test a new migration against an empty database and a copy of the previous schema.
- Scope every tenant query by `business_id` (and `store_id` where applicable). Use composite foreign keys when both sides must belong to the same business.
- Use database constraints for invariants that concurrency can break: unique partial indexes (one open register session per register), exclusion constraints (no overlapping appointments), `CHECK` constraints (non-negative prices, valid statuses).
- Documents (sales, receipts, cash closes) keep the identifiers, names and prices copied at the time; they are never recomputed from current data.
- Use `infra/scripts/backup.sh` for daily `pg_dump` backups. Keep a copy off the VPS and periodically verify a restore with `pg_restore` against an isolated database.

---

## File storage — Garage (S3-compatible)

- `S3Client` with `endpoint` from `S3_ENDPOINT`, `region` matching `garage.toml`, `forcePathStyle: true`.
- Two buckets: `S3_BUCKET` (**private**: receipts, cash-close and report PDFs, served with presigned URLs) and `S3_MEDIA_BUCKET` (**public read** through Garage's website endpoint at `media.<domain>`: product photos and the business logo, both from phase 2). The api has its own Garage key, limited to the media bucket.
- **Images are uploaded through the api, never directly to Garage**: max 8 MB, re-encoded with sharp to WebP variants (strips EXIF, validates the real bytes, limits pixels). Every upload gets a new random key, so objects are immutable and cached for a year.
- Key prefixes are tenant-scoped: `businesses/<businessId>/...`. Store object keys in PostgreSQL; the API builds URLs with `mediaOrigin(APP_URL)` (`@app/utils`, the same rule as the web CSP). `MEDIA_PUBLIC_URL` is only a development override.
- Garage's metadata engine is **SQLite**; never change `db_engine` on a volume that has data. Garage objects have no backup yet.

---

## Reverse proxy — Caddy

```
{$DOMAIN} {
	encode zstd gzip

	# Security headers: HSTS (max-age=0 on the local release gate), nosniff,
	# Referrer-Policy and X-Frame-Options DENY; see infra/caddy/Caddyfile.

	handle /api/* {
		reverse_proxy api:3000
	}
	handle /socket.io/* {
		reverse_proxy api:3000
	}
	handle {
		reverse_proxy web:3000
	}
}

s3.{$DOMAIN} {
	reverse_proxy garage:3900
}

media.{$DOMAIN} {
	reverse_proxy garage:3902 {
		header_up Host {$S3_MEDIA_BUCKET}.web.garage.localhost
	}
}
```

- Same origin for web and api, so no CORS and cookies work without extra configuration.
- `media.<domain>` serves only the public bucket: Garage's website endpoint picks the bucket from the `Host` header, which Caddy sets. There is no access log, because presigned URLs carry their signature in the query string.
- With `DOMAIN=localhost` Caddy issues a local certificate — this is how the production stack is tested on the dev machine.
- The `caddy_data` volume must be persistent, or certificates will be re-requested and hit Let's Encrypt rate limits.

---

## Docker & Compose

### Image rules

- Multi-stage Dockerfiles in `infra/docker/` (one shared by api and workers via `ARG APP`, one for web), base `oven/bun:1.4.5-alpine`.
- The web image uses Nitro's standalone `.output`. Pass `VITE_APP_URL` as a build argument.
- App containers run as a non-root user (`USER bun`) with every Linux capability dropped; third-party images keep their default user.
- Every long-running service has a `healthcheck`; dependents use `depends_on: condition: service_healthy`. The one-off `migrate` has none: the api waits for `service_completed_successfully`.
- No `env_file`: `compose.yaml` lists the variables of each service, so a new app variable must be added there too.
- Networks: `edge` (Caddy, web, api, Garage); `backend`, **internal** (api, workers, migrate, data services); and `egress` (workers only, for SMTP). The web cannot reach PostgreSQL or Valkey. The PostgreSQL superuser connects only through the Unix socket (`infra/postgres/pg_hba.conf`). When the networks change, run `down` (without `-v`) before `up`.
- `migrate` uses the api image without building it: run `build` or `pull` before `up`.
- Pin exact versions for third-party images (no `latest`).

### Compose files

| File                | Purpose                                                                    |
| ------------------- | -------------------------------------------------------------------------- |
| `compose.yaml`      | All services except Mailpit, networks, volumes, healthchecks               |
| `compose.dev.yaml`  | Adds Mailpit; publishes PostgreSQL, Valkey, Garage and Mailpit ports on `127.0.0.1` (through the `host_access` network, because `backend` is internal); puts Caddy and the apps in an inactive profile, so only the infrastructure starts |
| `compose.prod.yaml` | `restart: unless-stopped`, registry image tags, log rotation, only Caddy publishes ports |
| `compose.local.yaml`| Local release gate: fixes `DOMAIN=localhost`; Mailpit for outgoing email, publishing only its API on `127.0.0.1:8025` through the `local_ui` network (never on the VPS) |

### Production rules

- **Only Caddy publishes ports.** Docker-published ports bypass UFW.
- Log rotation on every service: `logging: { driver: json-file, options: { max-size: "10m", max-file: "3" } }`.
- Named volumes for `postgres_data`, `valkey_data`, `garage_data`, `garage_meta`, `caddy_data`, `caddy_config`.
- Images are built in CI and pushed to a registry; the VPS only pulls (`pull`, then `up -d --wait --no-build`), naming them with `IMAGE_PREFIX` and `IMAGE_TAG`. The web image is built for one domain (`VITE_APP_URL`).

---

## Environment variables

All variables are documented in `.env.example`. The lists below are the target: each app receives a variable once its code validates it and `compose.yaml` passes it. Real values live in `.env` on the server (`chmod 600`) and are versioned encrypted with SOPS + age. Each app validates its own variables with Zod at startup — that file is the source of truth. Values that differ between host and containers (`APP_URL`, `DATABASE_URL`, `VALKEY_URL`) are built in `compose.yaml` for containers. Quote any `.env` value containing spaces, `<`, `>` or `&`.

```
# api
NODE_ENV, DATABASE_URL (erp_app), DATABASE_URL_PLATFORM (erp_platform), VALKEY_URL, APP_URL, BETTER_AUTH_SECRET (≥ 32 chars),
SALE_TOKEN_SECRET / BOOKING_TOKEN_SECRET (HMAC for public receipt and booking links),
S3_ENDPOINT, S3_REGION, S3_MEDIA_BUCKET, S3_MEDIA_ACCESS_KEY_ID, S3_MEDIA_SECRET_ACCESS_KEY (key limited to the media bucket),
MEDIA_PUBLIC_URL (development only), LEGAL_CONTACT_EMAIL

# migrate (one-off)
DATABASE_URL_MIGRATIONS (erp_owner)

# workers
NODE_ENV, DATABASE_URL, VALKEY_URL, HEALTH_PORT (3001),
SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM,
S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (optional, web push)

# web
VITE_APP_URL (build time), API_INTERNAL_URL (http://api:3000)

# infra
IMAGE_PREFIX, IMAGE_TAG (VPS only: registry images of compose.prod.yaml),
DOMAIN, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, ERP_OWNER_PASSWORD, ERP_APP_PASSWORD, ERP_PLATFORM_PASSWORD, VALKEY_PASSWORD, GARAGE_RPC_SECRET, GARAGE_ADMIN_TOKEN, GARAGE_CAPACITY (optional, layout capacity, default 10GB)
```

---

## Development commands

```bash
# First time on a machine
bun install
bun run env:init            # .env from .env.example with random secrets (refuses to overwrite)

# Daily development: infra in Docker, apps on the host with hot reload
bun run infra:up            # postgres, valkey, garage, mailpit
bun run infra:init          # once per fresh volume: Garage layout, key, buckets (idempotent)
bun run db:migrate          # apply SQL migrations as erp_owner
bun run platform:create <email>              # first platform operator
bun run business:create <name> <owner-email> [--operator <email>] # new business + owner invitation (--operator: required with several active operators)
bun run dev                 # web (:3100), api (:3000) and workers in watch mode
bun run infra:down          # keeps volumes

# Quality
bun run build && bun run typecheck
bun run lint
bun run audit:prod          # production dependencies against known advisories (sends the list to the npm registry); fails from moderate up, see CONTRIBUTING.md
bun run test                # unit
bun run test:int            # integration (Testcontainers — Docker must be running)
bun run test:web            # Playwright flows — needs `bun run stack:up` running

# Production stack on the local machine (release gate) — stop the dev infra first
bun run stack:up            # DOMAIN=localhost, builds images
bun run stack:init
bun run smoke               # infra/scripts/smoke.sh against https://localhost
bun run stack:down

# Deploy (from main, after CI pushed the images)
DEPLOY_HOST=user@vps sh infra/scripts/deploy.sh <git-sha>   # checkout → pull → up --wait → smoke
```

Dev and local-prod stacks share the compose project `erp-tiendas` (`name:` in `compose.yaml`), so they share volumes but must not run at the same time; `COMPOSE_PROJECT_NAME` overrides it for throwaway runs. The previous implementation used the same name: on a machine that ran it, remove its containers and volumes first. On Windows run `env:init` and `infra:init` from Git Bash (they need `sh`). Mailpit UI in dev: `http://localhost:8025`.

---

## Testing

The goal: **anything that passes the release gate locally can be deployed to the VPS unchanged.**

| Level        | Tooling                                              | What it covers                                                   |
| ------------ | ---------------------------------------------------- | ---------------------------------------------------------------- |
| Unit         | `bun:test` (api, workers, utils), vitest (web `lib/`) | Pure business logic, no I/O                                      |
| Integration  | `bun:test` + **Testcontainers** (PostgreSQL, Valkey) | Repositories, constraints, transactions, BullMQ enqueue/process  |
| API E2E      | Supertest + socket.io-client                    | Endpoints, auth, validation, tenant isolation, WebSocket events  |
| Release gate | `pnpm stack:up` + `pnpm smoke`                  | Real images, Caddy, TLS, healthchecks, inter-container networking |

### Rules

- Tests live next to the source: `sale.service.spec.ts` alongside `sale.service.ts`; integration as `*.int-spec.ts`, E2E in `apps/api/test/`.
- Minimum coverage on business logic (services, processors, `@app/utils`): **80 %**. Money, tax, rounding, RUT, barcode, availability and state-machine helpers aim for 100 %.
- Integration tests use real PostgreSQL and Valkey — no mocks for the database or the queue.
- **Concurrency tests** for every invariant protected by the database: two sales of the last unit, two cashiers opening the same register, two bookings of the same slot, closing a session while a sale is in flight.
- **Tenant isolation tests** for every new tenant route: another business's member gets 404. The RLS tests of «Tenant isolation in the database» run for every tenant table.
- Processors are tested twice with the same job to prove idempotency.
- The smoke test runs against the production stack and **each phase extends it** with the flows it introduces. On the VPS the smoke test must never create users or send real emails.

---

## Roadmap

| Phase | Scope |
| ----- | ----- |
| 0 | Monorepo, Docker Compose, CI, health checks, smoke test |
| 1 | Auth, platform operator (creates businesses), invitations, stores, members and roles, module switches, row-level security, audit log |
| 2 | Catalog (products, services, categories, barcodes typed, scanned or read with the phone camera, store prices, price history, photos) and the business logo |
| 3 | Inventory (stock per store, movements, counts, waste, low-stock alerts) |
| 4 | Cash register / POS (registers, sessions, sales, payments, discounts with authorization, cash rounding, voids and returns, cash close, internal receipt) and customer credit (basic customers, account ledger, account payments) |
| 5 | Purchasing (suppliers, stock receipts with expiry date per line, average cost) and transfers between stores |
| 6 | Agenda (resources, schedules, appointments, availability, multi-session work, deposits, charging through POS, reminders) |
| 7 | Online booking, customers and history, reports and CSV export |
| 8 | Group classes and memberships (gyms), service consumption of supplies |
| Later | SII electronic documents, offline POS, promotions, expiry alerts and stock per lot, plans and billing |

Keep `docs/PRODUCT.md` and this table in sync when a phase starts or ends.

---

## Pre-deploy checklist

- [ ] `pnpm test`, `pnpm test:int` and `pnpm test:e2e` pass
- [ ] `pnpm audit:prod` passes and every entry of `infra/audit-ignore.json` is still justified
- [ ] `pnpm stack:up` + `pnpm smoke` pass locally with the exact image tag to deploy
- [ ] `.env` on the VPS matches `.env.example`
- [ ] DNS for `<domain>`, `s3.<domain>` and `media.<domain>` points to the VPS
- [ ] VPS firewall allows only 22, 80, 443; SSH with keys only
- [ ] Only Caddy publishes ports in `compose.prod.yaml`
- [ ] Migrations applied; Garage layout, buckets and key created
- [ ] `erp_app` has no `BYPASSRLS` and owns no table; the three database passwords differ
- [ ] Valkey running with `noeviction` and AOF
- [ ] Backup cron installed and a restore tested
- [ ] Log rotation configured on every service

---

## Code conventions

- **File names**: kebab-case (`sale.service.ts`)
- **Class names**: PascalCase (`SaleService`)
- **Variable/function names**: camelCase
- **Global constants**: SCREAMING_SNAKE_CASE
- **Database**: snake_case tables and columns, plural table names; API/JSON fields in camelCase
- **Code and identifiers in English**; user-facing text and routes in Spanish (Chile)
- **Git branches**: `feat/`, `fix/`, `chore/`, `infra/`, `docs/`
- **Commits**: Conventional Commits (`feat(pos): register cash close`, `fix(inventory): transfer rounding`)

---

## Future scaling reference

| Component     | Action when you grow                                                       |
| ------------- | -------------------------------------------------------------------------- |
| VPS           | Scale vertically first (more CPU/RAM)                                      |
| api           | Run 2+ replicas behind Caddy; Socket.IO already scales via the Redis adapter |
| workers       | Increase `concurrency`, or split a heavy queue into its own container      |
| PostgreSQL    | Add replication when availability targets require it                       |
| Garage        | Add nodes to the cluster layout for replication                            |
| Observability | Add Grafana + Loki + Prometheus when `docker logs` is no longer enough     |
| Secrets       | Move to Infisical or OpenBao when more people need access                  |
