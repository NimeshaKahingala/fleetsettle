-- 0045_day_record_one_live_card.sql
--
-- GAP-281. 0001 gave `day_record` a table-wide
-- `UNIQUE (daily_lease_id, business_date)`, and 0022 and 0027 both kept it
-- that way because a voided card and its replacement never shared a key: a
-- driver or arrangement change always opens a new `daily_lease_id`.
--
-- Skipping a day is the exception. It voids the card under the same lease, so
-- undoing the skip left a voided card that refused a new one, and the day
-- could never be recorded. The rule the index is there for is one *live* card
-- for each lease and day, which is what it now says. Which voided cards may be
-- followed by a new one stays the application's decision (data-model.md §7).
--
-- The name is kept: `confirmDay` recognises this violation by it.
ALTER TABLE day_record DROP CONSTRAINT day_record_daily_lease_id_business_date_key; -- allow: relaxed to the partial form below in the same transaction; every existing row already satisfies it

CREATE UNIQUE INDEX day_record_daily_lease_id_business_date_key
  ON day_record (daily_lease_id, business_date)
  WHERE voided_at IS NULL;
