-- 0049_idempotency_request_key_other_money.sql
--
-- GAP-279. Migration 0043 gave payments, costs and banking a key that marks a
-- repeated save as the same one. Every other money entry a person can save by
-- hand had none, so trying again after a lost answer recorded it twice:
-- outright for an advance, a payout, a contribution, a top-up, a recovery, a
-- late charge or a new loan; up to a limit for the rest.
--
-- The same column and the same partial unique index as 0043, on the table each
-- of those entries is saved in. Nullable, with no backfill: rows already here
-- have no key, and neither do the rows other flows write into these tables.
--
-- No new table, so the assert_period_open() list, the audit trigger and the
-- archive guard are unchanged. Their triggers run BEFORE INSERT, ahead of
-- these indexes, so they can refuse a repeat first; the server looks the key
-- up before and after for that reason (GAP-288, domain/request-key.ts).
ALTER TABLE advance              ADD COLUMN request_key uuid;
ALTER TABLE advance_settlement   ADD COLUMN request_key uuid;
ALTER TABLE deposit_movement     ADD COLUMN request_key uuid;
ALTER TABLE offset_record        ADD COLUMN request_key uuid;
ALTER TABLE capital_contribution ADD COLUMN request_key uuid;
ALTER TABLE partner_payout       ADD COLUMN request_key uuid;
ALTER TABLE write_off            ADD COLUMN request_key uuid;
ALTER TABLE write_off_recovery   ADD COLUMN request_key uuid;
ALTER TABLE adjustment           ADD COLUMN request_key uuid;
ALTER TABLE obligation           ADD COLUMN request_key uuid;
ALTER TABLE payment_correction   ADD COLUMN request_key uuid;
ALTER TABLE vehicle_loan         ADD COLUMN request_key uuid;
ALTER TABLE loan_payment         ADD COLUMN request_key uuid;

CREATE UNIQUE INDEX advance_request_key_key              ON advance (business_id, request_key)              WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX advance_settlement_request_key_key   ON advance_settlement (business_id, request_key)   WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX deposit_movement_request_key_key     ON deposit_movement (business_id, request_key)     WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX offset_record_request_key_key        ON offset_record (business_id, request_key)        WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX capital_contribution_request_key_key ON capital_contribution (business_id, request_key) WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX partner_payout_request_key_key       ON partner_payout (business_id, request_key)       WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX write_off_request_key_key            ON write_off (business_id, request_key)            WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX write_off_recovery_request_key_key   ON write_off_recovery (business_id, request_key)   WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX adjustment_request_key_key           ON adjustment (business_id, request_key)           WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX obligation_request_key_key           ON obligation (business_id, request_key)           WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX payment_correction_request_key_key   ON payment_correction (business_id, request_key)   WHERE request_key IS NOT NULL;
CREATE UNIQUE INDEX loan_payment_request_key_key         ON loan_payment (business_id, request_key)         WHERE request_key IS NOT NULL;

-- vehicle_loan has no business_id: it belongs to a business through its
-- vehicle (data-model.md §4.4), and a vehicle belongs to exactly one. So the
-- vehicle stands in for the business here, and one business's key still never
-- blocks another's.
CREATE UNIQUE INDEX vehicle_loan_request_key_key         ON vehicle_loan (vehicle_id, request_key)          WHERE request_key IS NOT NULL;

-- What the person sent that the row above does not keep as it was sent, so a
-- repeat can be told from a different entry (data-model.md §10.2). Written
-- beside request_key and read only when that key comes again: never a figure
-- for a report. Money is held as a string of minor units, as on the wire.
--   obligation        a late charge: its amount, which a late fee then changes,
--                     and whether it was to be taken from the driver's fee
--   vehicle_loan      the vehicle's price, kept on the vehicle and editable there
--   adjustment        its date, when one was given
--   deposit_movement  which of the three deposit requests made it
--   expense           whether it was left to the server to say who bears it,
--                     which it answers from the vehicle's arrangement
ALTER TABLE obligation           ADD COLUMN request_details jsonb;
ALTER TABLE vehicle_loan         ADD COLUMN request_details jsonb;
ALTER TABLE adjustment           ADD COLUMN request_details jsonb;
ALTER TABLE deposit_movement     ADD COLUMN request_details jsonb;
ALTER TABLE expense              ADD COLUMN request_details jsonb;

-- Applying a deposit writes one movement for each due it reaches. Each after
-- the first names the first, which carries the key, so undoing any one of them
-- shows that the entry no longer stands as it was saved.
ALTER TABLE deposit_movement     ADD COLUMN applied_with_id uuid REFERENCES deposit_movement(id);
