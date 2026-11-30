@AGENTS.md

# Khata

AI-first shop book for small shops in Nepal: customers with a khata (udhaaro ledger), sales with partial payments, suppliers the shop owes, products and stock (with packs), quotations, expenses, the daily galla (cash) count, reminders and reports, in English or Nepali. Users are shop owners with no accounting background. Keep it simple: no new sidebar modules (new screens hang off the dashboard or an existing page), no accounting jargon in the UI.

## Commands

```bash
npm run dev          # http://localhost:3000 (real AI keys from .env.local)
npm test             # vitest unit tests, in-memory DB
npm run test:e2e     # Playwright: builds nothing, runs `next start` on the existing .next build
npx next build       # run before test:e2e if src/ changed
npm run typecheck    # next typegen + tsc
npx eslint src tests/unit tests/e2e
```

Before calling work done, all of these must pass: typecheck, eslint, `npm test`, `npx next build`, `npm run test:e2e`.

## Layout

- `src/lib/services/*`: every business rule. Server actions and routes stay thin and call these. Each takes an `Actor` (`shopId`, `userId`, `role`, `source`) and must scope every query by `shop_id`.
  - `customers` (khata, FIFO payments, advances, khata link token), `sales` (bills, returns, cancel, old udhaaro), `suppliers` (purchases, supplier payments, supplier khata), `products`, `quotations`, `expenses`, `reports` (periods incl. BS month / fiscal year), `cash` (galla), `recurring` (regular customers), `festivals`, `shop` (users, settings, language), `files`.
- `src/app/actions.ts`: all server actions go through `act()` (session check, `UserError` → friendly message, revalidate).
- `src/app/(app)/*`: logged-in pages. Off the sidebar: `/galla`, `/customers/reminders`, `/suppliers/[id]` (reached from the dashboard and Products → Suppliers).
- Public, no login (the random token is the only key): `/share/[token]` (bill PDF), `/k/[token]` (customer's own khata + payment QR) and `/k/[token]/qr`.
- `src/app/print/sale/[id]`: 58/80mm thermal receipt, outside the app shell.
- `src/app/api/*`: AI endpoint, PDFs, files, uploads, search, CSV export.
- `src/lib/bills.ts` (bill/reminder/daily-summary text), `pdf.tsx`, `sms.ts` (optional Sparrow SMS), `origin.ts` (public URLs, `APP_URL` wins), `i18n.ts` + `i18n-ne.ts`.
- `src/lib/ai/*`: prompt → provider chain → lenient zod parse (`schema.ts`) → `buildDraft` (fuzzy matching in `match.ts`) → user edits the draft card → `commit.ts` saves.
- `src/components/*`: client UI. `ui.tsx` holds the primitives, `use-action.ts` runs server actions.
- `src/lib/constants.ts`, `format.ts` and `i18n*.ts` are the shared modules safe to import from client components. `services/*` import `node:` modules.

## Rules that matter

- **Money is integer paisa** everywhere in the DB and services. Convert at the edges (`toPaisa`/`toRupees`). Totals are rounded per line in `computeTotals`. Don't recompute totals in rupee floats and send them back; send `paid: null` for "fully paid".
- **Balances are derived, never stored**: sales − payments − returns. Advances are moved with pairs of `method = 'advance'` payment rows that net to zero (see `applyAdvance`). Those rows are hidden from the ledger and excluded from "received".
- **Supplier dues work the same way**: purchases − `supplier_payments` rows. `purchases.paid` is a dead column (moved to rows by the `user_version` 1 migration); don't read or write it.
- **Old udhaaro** is a sale with `kind = 'opening'` and no product. Every sales report filters `kind = 'sale'`; customer balances and "received" include it.
- **Packs**: a line sold or bought by the pack stores `unit_factor` (pieces per pack). Stock moves `qty × unit_factor`; price and `cost_price` on the line are per pack.
- **Dates** are `YYYY-MM-DD` business dates in Asia/Kathmandu (`todayISO()`), never UTC `date('now')`. Show AD and BS (`formatDateBoth`). BS→AD conversion happens in code, never by the model.
- **The AI never writes to the DB.** It returns a draft, and only `commitDraft` (after the user presses Save) creates records. An ambiguous customer (two "Ram"s) must block Save, never create a duplicate.
- **AI providers**: Groq first, then OpenRouter. OpenRouter is restricted to `:free` models unless `AI_ALLOW_PAID_MODELS=1`. Keep `max_tokens` small (Groq free tier is 8K tokens/min). Use `AI_PROVIDER=mock` for tests.
- **Roles**: staff can't see or change cost price or profit, and can't void, archive, delete, cancel quotations, or change settings. Enforce this in services, not only in the UI.
- **Ids from the browser** (customer, product, supplier, file, sale item) must be checked against the shop (`assertOwnFile`, `getCustomer(shopId, id)`, etc.).
- Every mutation calls `logActivity` with a human-readable message. That's the shop's trust trail.
- Sessions carry `session_version`. Bump it to log someone out everywhere (access off, password change).
- **UI text** goes through `t()`: `makeT(user.language)` in server components, `useT()` in client ones. Add the Nepali to `src/lib/i18n-ne.ts` in the same change. Customer-facing pages (`/k/[token]`) show both languages.
- **Schema**: add columns with `addColumn` in `migrate()`; gate one-time data moves on `PRAGMA user_version`.

## Flows

**A form save.** Client form → `useAction().run(serverAction)` → `act()` in `actions.ts` (session → `Actor`, rupees → paisa) → service (validates, checks browser ids against the shop, writes inside `tx()`, calls `logActivity`) → `revalidatePath("/", "layout")` → the hook shows the toast and navigates to `href` or refreshes.

**The AI box.** Text, voice, photo or PDF → `POST /api/ai` saves files → `runAi()` (`pipeline.ts`): voice → Whisper transcript, PDF → text, images go to the vision model → `buildContext()` puts only the relevant customers, products (with packs) and suppliers (with dues) into the prompt → `chat()` (Groq, then free OpenRouter) → `parseAiOutput()` (lenient zod) → a `query` intent is answered from the DB by `answerQuery()`; anything else goes through `buildDraft()` (fuzzy-match customer/supplier/product, pack units, BS dates converted in code, warnings) → `DraftCard`, where the user edits → Save → `commitDraftAction` → `commitDraft()` (strict zod, ambiguity check) → the same services with `source: "ai"`. Draft types: sale, quotation, payment, expense, purchase, supplier_payment, opening_balances (old khata photo), customer, product.

**Customer money.**
- Sale: `createSale()` writes the bill and lines, takes `qty × unit_factor` out of stock, adds a payment row for what was paid now, then `applyAdvance()` uses any advance on the khata. Walk-in sales must be fully paid.
- Payment on the khata: `recordCustomerPayment()` spreads it over the oldest unpaid bills; anything left is an advance row (`sale_id NULL`).
- Return: `createReturn()` adds return rows and puts stock back. The money goes back as a negative payment (refund) or stays as advance (a pair of `advance` rows).
- Cancel: `voidSale()` puts stock back, and money paid becomes an advance.
- Old udhaaro: `createOpeningBalance()` adds a `kind = 'opening'` sale with one line and no product.
- Balance = sales − payments − returns, computed in SQL every time.

**Supplier money.** `createPurchase()` adds stock (`qty × unit_factor`), sets the per-piece cost price, creates unknown products, and adds a `supplier_payments` row for what was paid now. Buying on credit needs a supplier. `recordSupplierPayment()` settles the oldest purchases first, and its rows share a `group_key` so the supplier khata shows one line. `paySupplier()` pays one purchase. Old dues are a purchase with no items.

**Galla.** `cashDay(date)`: opening = the previous closing's `counted − taken_out` (or typed in on the first count) → expected = opening + cash payments that day (refunds are negative) − cash expenses − cash supplier payments. QR, bank and udhaaro are shown separately and never count as cash. `closeCashDay()` upserts one row per date, so a recount replaces it.

**Reminders.** `customerShareToken()` makes the khata link on first use → `reminderText()` adds the amount, the link and the upcoming festival (`upcomingFestival()`, within 21 days) → WhatsApp / Viber / SMS links open on the owner's phone and `markReminded()` logs it. Paid bulk SMS (`sendSmsRemindersAction`) is owner-only and needs `SPARROW_SMS_TOKEN` + `SPARROW_SMS_FROM`.

**Regular customers.** `pendingFor()` counts unbilled days (daily) or BS months (monthly) since `billed_until` → `billRecurring()` makes one udhaaro sale and moves `billed_until` (monthly bills through the end of the current BS month).

**Language.** `users.language` → `SessionUser.language` → `makeT()` on the server and `LangProvider`/`useT()` in the shell. The sidebar toggle calls `setLanguageAction` and refreshes.

## Gotchas already hit

- `node:sqlite` is loaded via `process.getBuiltinModule` in `db.ts`, because Turbopack dev can't bundle it. Don't change it back to an import.
- `node:sqlite` rows have a null prototype, which React can't pass to client components. `all()`/`one()` copy them; keep it that way.
- In `useAction`, navigate before calling `onSuccess`, and don't close a modal from a create that navigates away. Closing runs `history.replaceState`, which cancels the push.
- Modals portal to `document.body` (sticky headers create stacking contexts) and render nothing on the server.
- Page layouts use container queries (`@container` on the main pane, `@3xl:`/`@5xl:`), not viewport breakpoints, because the AI side panel shrinks the pane.
- `customerShareToken()` writes on first read, so pages that list owing customers create tokens as they render. That's intended.
- The bill form autosaves to `localStorage` (`khata-unsaved-sale`/`-quotation`) and restores it in an effect after mount, never during render (that would cause a hydration mismatch). It's cleared on a successful save.
- Translating inside `Modal`/`Trigger` is safe for already-translated text: `t()` returns unknown keys unchanged.
- The dev server migrates `data/khata.db` on its first request after a schema change. Back up `khata.db` and `khata.db-wal` together (WAL mode) before trying risky migrations.
- Next 16: `params`/`searchParams`/`cookies()` are async; use `PageProps<"/route">` and `RouteContext<"/route">`. Middleware is called `proxy`. Read `node_modules/next/dist/docs/` before using an API you're unsure of.

## Tests

- Unit (`tests/unit`): `freshShop()` gives a clean in-memory shop; `rs(n)` converts rupees to paisa. Every fixed bug keeps a regression test (`edge-*.test.ts`, `ai-live-regressions.test.ts`).
- E2E (`tests/e2e`): import `test`/`expect` from `./helpers`, whose fixture fails on page errors and 5xx. Use role/label selectors, web-first assertions, and unique names via `uid()`. No sleeps. `mobile.spec.ts` runs only in the Pixel 7 project. All specs share one database and the owner login, so a test that changes shared state (e.g. language) must restore it in `finally`. The mock AI grammar is in `src/lib/ai/mock.ts`.
- `tests/ai-live`: manual accuracy runs against the real APIs (`npx tsx tests/ai-live/run.ts`). They spend free-tier quota, so don't run them in CI. Excluded from tsconfig.

## Style

TypeScript strict, functional React components, Tailwind with the tokens in `globals.css` (Twenty-like: 13px Inter, gray surfaces, one blue accent). User-facing text is short and plain, and uses words shop owners use (udhaaro, khata, bill). Comments explain why, not what.
