-- 0043_idempotency_request_key.sql
--
-- GAP-274/GAP-271. A second tap, or a second try after an answer that never
-- came, recorded the same money twice: nothing marked the two requests as one,
-- and nothing here refused the second row.
--
-- The client now sends one key with every try of one entry. The index refuses
-- the second row and the handler answers with the first.
--
-- Nullable, with no backfill: rows already here have no key, and neither do
-- the rows other flows write into these tables (a confirmed day, a recovery, a
-- loan payment, an opening balance). The index leaves them alone.
--
-- Scoped by business: one business's key must never answer, or block,
-- another's write.
--
-- No new table, so the assert_period_open() list is unchanged. That trigger
-- runs BEFORE INSERT, ahead of the index, so a closed period refuses a write
-- exactly as it did.
ALTER TABLE payment       ADD COLUMN request_key uuid;
ALTER TABLE expense       ADD COLUMN request_key uuid;
ALTER TABLE banking_event ADD COLUMN request_key uuid;

CREATE UNIQUE INDEX payment_request_key_key       ON payment (business_id, request_key)       WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX expense_request_key_key       ON expense (business_id, request_key)       WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX banking_event_request_key_key ON banking_event (business_id, request_key) WHERE request_key IS NOT NULL;
