-- 0051_advance_trip_same_business.sql
--
-- GAP-353. advance.trip_id was checked only against trip(id), so one
-- business's advance could name another business's trip. The owner of the trip
-- could then not close it: INV-17's check counted every advance naming the
-- trip, whoever's it was. The API now refuses to write such a row; this file
-- makes it impossible, and stops the ones already here from counting.

-- 1. INV-17's check looks only at live advances of the trip's own business.
--
-- voided_at is a second fault in the same line, and needs no second business.
-- Voiding an advance leaves its status 'open', and a voided advance cannot be
-- settled, so a trip that ever had one could never be closed. The application's
-- own check already left voided ones out.
CREATE OR REPLACE FUNCTION assert_advances_settled() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'closed' AND EXISTS (
       SELECT 1 FROM advance
        WHERE trip_id = NEW.id
          AND business_id = NEW.business_id
          AND status <> 'settled'
          AND voided_at IS NULL) THEN
    RAISE EXCEPTION 'trip % has an unreconciled driver advance (INV-17)', NEW.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- 2. An advance and its trip belong to one business. As in 0016, id is already
-- trip's primary key: the pair is unique for the foreign key's sake only.
-- MATCH SIMPLE (the default) lets an advance with no trip keep saving, and
-- business_id is NOT NULL on both tables, so there is no NULL to hide behind.
ALTER TABLE trip ADD CONSTRAINT trip_id_business_id_key UNIQUE (id, business_id);

-- NOT VALID: new rows are checked, rows already here are not. A database may
-- hold a bad one, and this file neither fails on it nor decides what becomes
-- of somebody's money. Settling or voiding such a row still works, because the
-- key is checked again only when trip_id or business_id changes. Validating it
-- is for a later migration, once those rows have been looked for.
--
-- 0001's advance_trip_id_fkey stays: it is the one that is known to hold for
-- every row, old ones included.
ALTER TABLE advance
  ADD CONSTRAINT advance_trip_business_fkey
    FOREIGN KEY (trip_id, business_id) REFERENCES trip (id, business_id) NOT VALID;
