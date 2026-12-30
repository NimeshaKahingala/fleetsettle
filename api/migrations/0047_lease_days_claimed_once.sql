-- 0047_lease_days_claimed_once.sql
--
-- GAP-278, INV-29. One vehicle could be rented out twice for the same dates,
-- and pressing Start again after a lost answer did exactly that, with a second
-- rent due and a second deposit. `lease` has had no rule against it since 0001.
--
-- Why a trigger and not the exclusion constraint `daily_lease` has: a
-- constraint is checked against every row already in the table, so one pair of
-- overlapping rentals in any database would fail this migration. A constraint
-- that left the old rows out would also let a new rental overlap one of them,
-- which is the case that matters most. This refuses every new claim against
-- every rental, old or new, and changes no row already there.
--
-- What it covers: a new rental, and any later change that gives a rental days
-- it did not have. What it does not: two rentals that overlap already (closing
-- or shortening either still works), and a trip or a daily lease over the same
-- days (`one_arrangement_per_vehicle_day` and the application, DM §4.1).

-- ---------------------------------------------------------------------------
-- The days a rental has, as far as another rental is concerned (W-46).
--
-- `end_date` is its last day, but a rental that starts on that day takes it:
-- "a same-day handover belongs to the incoming lease". So the last day is left
-- out here. Not so for a rental of one day still running, or two of them could
-- be started on that day; once it is closing, that day too is the next one's.
--
-- A draft has no days. Nor has a closed rental with no last day recorded: it
-- says nothing about when it ended.
CREATE FUNCTION lease_claimed_days(status text, start_date date, end_date date)
RETURNS daterange LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN status = 'draft' OR (status = 'closed' AND end_date IS NULL) THEN 'empty'::daterange
    -- Said first: GREATEST passes over a NULL and would end the rental.
    WHEN end_date IS NULL THEN daterange(start_date, NULL)
    WHEN status = 'active' THEN daterange(start_date, GREATEST(end_date, start_date + 1))
    ELSE daterange(start_date, GREATEST(end_date, start_date))
  END
$$;

-- ---------------------------------------------------------------------------
-- The vehicle row is locked before the other rentals are read, so of two
-- requests at the same moment the second waits and then sees the first. The
-- read is a new statement, so it sees what was committed during the wait.
--
-- NO KEY UPDATE conflicts with itself, with the FOR SHARE that 0044's guard
-- takes for a trip or a daily lease, and with the archive's FOR UPDATE. It does
-- not block an ordinary foreign key check on the vehicle.
CREATE FUNCTION assert_lease_days_free() RETURNS trigger AS $$
DECLARE
  claims daterange := lease_claimed_days(NEW.status, NEW.start_date, NEW.end_date);
  had    daterange;
  other  uuid;
BEGIN
  -- A rental that already overlaps another must still be able to close, so one
  -- that keeps its first day answers only for the days it adds at the end. One
  -- whose first day moves is asked about all its days, like a new one, unless
  -- they are all days it already had.
  IF TG_OP = 'UPDATE' AND NEW.vehicle_id = OLD.vehicle_id THEN
    had := lease_claimed_days(OLD.status, OLD.start_date, OLD.end_date);
    IF claims <@ had THEN
      RETURN NEW;
    END IF;
    -- Only then is what is left one unbroken range, which `-` insists on.
    IF lower(claims) = lower(had) THEN
      claims := claims - had;
    END IF;
  END IF;

  IF isempty(claims) THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM vehicle v WHERE v.id = NEW.vehicle_id FOR NO KEY UPDATE;

  SELECT l.id INTO other
    FROM lease l
   WHERE l.vehicle_id = NEW.vehicle_id
     AND l.id <> NEW.id
     AND lease_claimed_days(l.status, l.start_date, l.end_date) && claims
   LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'vehicle % is already rented on some of % (lease %)', NEW.vehicle_id, claims, other
      USING ERRCODE = 'FS004';
  END IF;

  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Triggers of one kind fire in name order. These must come before
-- `lease_vehicle_archive_guard`, which takes the weaker lock on the same row:
-- two rentals that each held that one first would wait for each other.
CREATE TRIGGER lease_days_free_insert BEFORE INSERT ON lease
  FOR EACH ROW EXECUTE FUNCTION assert_lease_days_free();

CREATE TRIGGER lease_days_free_update BEFORE UPDATE OF vehicle_id, status, start_date, end_date ON lease
  FOR EACH ROW EXECUTE FUNCTION assert_lease_days_free();
