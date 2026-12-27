-- 0043_idempotency_request_key.sql
--
-- GAP-274/GAP-271. A fast double-submit, or a money write retried after a
-- lost reply, records money twice: the request carried nothing to mark it as
-- the same one, and no constraint refused the second row. The only guard was
-- a submit button disabled while saving — two buttons were not even that, and
-- a disabled button does nothing for an automatic or manual retry on a slow
-- connection.
--
-- The fix follows CLAUDE.md → Writes exactly: "Idempotency lives in the
-- constraints, not in code." The client mints one UUID per user action (a
-- single press of Record/Confirm/Save), reuses it for every retry of that
-- action, and sends it as `request_key`. A partial unique index on
-- `(business_id, request_key)` makes a second request with the same key a
-- unique violation the handler catches and treats as success — it returns the
-- first write's own result. This is the same discipline the cron paths
-- already use (CLAUDE.md: "a job that fires twice should be a no-op").
--
-- Forward-only and additive. The column is nullable with no default and no
-- backfill: every existing row keeps `request_key = NULL`, and so do all the
-- system-minted money writes that never pass through these three endpoints
-- (confirmDay, write-off, incident, vehicle-loan, the opening-balance batch,
-- and every void-and-replace). The index is `WHERE request_key IS NOT NULL`,
-- so those NULL-keyed rows are never constrained and never collide — only a
-- row actually carrying a client key is deduplicated.
--
-- Scope is `(business_id, request_key)`, never `request_key` alone: a key is
-- a tenant-local fact, and two businesses must never be able to collide one
-- another's writes (W-39 — business_id is never nullable on a money table).
--
-- Interaction with the period-open trigger (INV-10): none that weakens it.
-- `assert_period_open()` is a BEFORE INSERT/UPDATE trigger (migration 0001),
-- so it runs *before* the unique index is ever checked. A genuine write into
-- a closed period is still refused by the trigger exactly as before; the
-- unique index only ever fires on a duplicate whose `posted_period_id` is the
-- currently-open period `resolvePeriodLinkage` just stamped (a late month
-- rides in `belongs_to_period_id`), so the trigger passes and the duplicate
-- is caught as a unique violation. Adding this key lets no write into a
-- closed period that the trigger would otherwise have refused.
--
-- No new table, so the `assert_period_open()` array (migration 0001) and the
-- audit-log trigger list (migration 0002) are unchanged, and the DM §13 drift
-- assertion (api/scripts/assert-no-trigger-drift.sql) still returns zero rows:
-- payment, expense and banking_event already carry posted_period_id and
-- already have both triggers. The audit trigger reads `to_jsonb(NEW)`
-- (migration 0002), so it captures the new column automatically.

ALTER TABLE payment       ADD COLUMN request_key uuid;
ALTER TABLE expense       ADD COLUMN request_key uuid;
ALTER TABLE banking_event ADD COLUMN request_key uuid;

CREATE UNIQUE INDEX payment_request_key_key       ON payment       (business_id, request_key) WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX expense_request_key_key       ON expense       (business_id, request_key) WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX banking_event_request_key_key ON banking_event (business_id, request_key) WHERE request_key IS NOT NULL;
