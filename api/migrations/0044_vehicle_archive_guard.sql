-- 0044_vehicle_archive_guard.sql
--
-- GAP-264. An archived vehicle takes "no new allocations" (FL ST-1), and the
-- archive sheet says it is hidden from new work, but nothing enforced either:
-- a rental, a daily lease, a trip or a cost dated last week could all be
-- recorded on one. Owner's decision: block new work, allow late entries.
--
--   new work            lease, daily_lease, trip           always refused
--   late entries        expense, incident, day_record      allowed when dated on
--                                                          or before the day the
--                                                          vehicle was archived
--   the bills of an incident    expense with incident_id   allowed whatever its
--   already on the record                                  date
--
-- The shape is 0031/0034's archived-party guard, one table over: a BEFORE
-- INSERT trigger, so a write path added next year is covered without anybody
-- remembering to check; its own SQLSTATEs, so no message text is load-bearing;
-- and FOR SHARE on the vehicle row, which conflicts with the FOR UPDATE that
-- archiving takes (domain/vehicles.ts), so an archive and a concurrent booking
-- cannot both succeed by each reading the other's pre-commit state.
--
-- What is deliberately NOT guarded, because it is not new work: an obligation,
-- a payment, an adjustment or a write-off (money owed on an old rental is
-- still collected), a billing period, an odometer reading, and every UPDATE
-- except the one named below, so voiding, closing and cancelling keep working.

-- ---------------------------------------------------------------------------
-- The day it was archived, as a business date.
--
-- The late-entry rule compares two business dates, so this is a `date` the
-- application passes in, never a timestamp converted at read time.
ALTER TABLE vehicle ADD COLUMN archived_on date;

COMMENT ON COLUMN vehicle.archived_on IS
  'GAP-264: the business date this vehicle was archived; NULL while active. '
  'A cost, incident or daily-lease day dated on or before it may still be '
  'recorded. Written by the archive, cleared by the unarchive.';

-- Vehicles already archived. The audit trail has the moment for anything
-- archived since 0041; for one archived before that nobody recorded a day, so
-- it takes the day this migration runs. That is the permissive direction: the
-- cost of guessing late is that a real late cost is accepted, the cost of
-- guessing early is that one is refused.
--
-- Both are read in the business's own timezone, never the server's.
UPDATE vehicle v
   SET archived_on = (
         COALESCE(
           (SELECT max(a.changed_at)
              FROM audit_log a
             WHERE a.table_name = 'vehicle'
               AND a.record_id = v.id
               AND a.after_json ->> 'lifecycle' = 'archived'
               AND a.before_json ->> 'lifecycle' IS DISTINCT FROM 'archived'),
           now()
         ) AT TIME ZONE b.timezone)::date
  FROM business b
 WHERE b.id = v.business_id
   AND v.lifecycle = 'archived';

-- No CHECK tying archived_on to lifecycle. Production migrations are applied
-- by hand before the Worker that writes this column is deployed, and in that
-- gap a CHECK would turn every archive into a 500. The function below reads
-- a missing day as "no late entries", so the gap fails closed instead.
--
-- Not handled here: a vehicle archived earlier with a trip still booked. From
-- now on that archive is refused (domain/vehicles.ts), but changing the state
-- of a vehicle somebody chose to archive is not a migration's decision. The
-- trip can be closed or cancelled as it is; a cost of it dated after the
-- archive needs the vehicle unarchived first, which the refusal says.

-- ---------------------------------------------------------------------------
-- With no argument: new work, refused outright (FS002).
-- With one: the name of the row's own business-date column, refused only when
-- that date is after the vehicle was archived (FS003).
--
-- W-50's replace half is an INSERT, the point 0031 makes at length. A row that
-- replaces an earlier one on the same vehicle passes as long as it does not
-- move the date later than both the archive and the original: a correction to
-- a recorded cost always works, and is not a way round the date rule.
CREATE OR REPLACE FUNCTION assert_vehicle_not_archived() RETURNS trigger AS $$
DECLARE
  row_json      jsonb := to_jsonb(NEW);
  ref           uuid  := (row_json ->> 'vehicle_id')::uuid;
  state         text;
  since         date;
  fact_date     date;
  prior_vehicle uuid;
  prior_date    date;
  incident_ref  uuid  := (row_json ->> 'incident_id')::uuid;
BEGIN
  -- An overhead cost names no vehicle (UC-66).
  IF ref IS NULL THEN
    RETURN NEW;
  END IF;

  -- Locked whatever its state, then read: filtering on lifecycle here would
  -- lock nothing in the common case (0034).
  SELECT v.lifecycle, v.archived_on INTO state, since
    FROM vehicle v WHERE v.id = ref FOR SHARE;
  -- No row is the foreign key's violation to report, not this function's.
  IF NOT FOUND OR state = 'active' THEN
    RETURN NEW;
  END IF;

  IF TG_NARGS = 0 THEN
    RAISE EXCEPTION 'vehicle % is %: no new % on it', ref, state, TG_TABLE_NAME
      USING ERRCODE = 'FS002';
  END IF;

  fact_date := (row_json ->> TG_ARGV[0])::date;
  IF since IS NOT NULL AND fact_date <= since THEN
    RETURN NEW;
  END IF;

  -- An incident stays open for weeks and its repair bills arrive over them
  -- (F-3.4). The incident has to be this business's, on this vehicle, and have
  -- happened by the day it was archived: 0015's foreign key would refuse
  -- another vehicle's anyway, but this function must not lean on a check that
  -- runs after it. `since` NULL compares as NULL, so a vehicle with no
  -- recorded day gets no exemption.
  IF incident_ref IS NOT NULL AND EXISTS (
       SELECT 1 FROM incident i
        WHERE i.id = incident_ref
          AND i.vehicle_id = ref
          AND i.business_id = (row_json ->> 'business_id')::uuid
          AND i.occurred_on <= since) THEN
    RETURN NEW;
  END IF;

  IF (row_json ->> 'replaces_id') IS NOT NULL THEN
    EXECUTE format('SELECT vehicle_id, %I FROM %I WHERE id = $1', TG_ARGV[0], TG_TABLE_NAME)
       INTO prior_vehicle, prior_date USING (row_json ->> 'replaces_id')::uuid;
    IF prior_vehicle = ref AND fact_date <= prior_date THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'vehicle % is %: % dated % is after it was archived',
                  ref, state, TG_TABLE_NAME, fact_date
    USING ERRCODE = 'FS003';
END $$ LANGUAGE plpgsql;

-- New work.
CREATE TRIGGER lease_vehicle_archive_guard BEFORE INSERT ON lease
  FOR EACH ROW EXECUTE FUNCTION assert_vehicle_not_archived();

CREATE TRIGGER daily_lease_vehicle_archive_guard BEFORE INSERT ON daily_lease
  FOR EACH ROW EXECUTE FUNCTION assert_vehicle_not_archived();

CREATE TRIGGER trip_vehicle_archive_guard BEFORE INSERT ON trip
  FOR EACH ROW EXECUTE FUNCTION assert_vehicle_not_archived();

-- The one guarded UPDATE. A hold is an enquiry (ST-5); confirming it is the
-- moment it becomes a real booking with a fare owed, which is new work.
CREATE TRIGGER trip_vehicle_archive_guard_confirm BEFORE UPDATE ON trip
  FOR EACH ROW WHEN (OLD.status = 'hold' AND NEW.status = 'booked')
  EXECUTE FUNCTION assert_vehicle_not_archived();

-- Late entries. `finance` is the interest half of a loan payment (F-12.2),
-- never a cost somebody types: a payment against a loan that already exists.
CREATE TRIGGER expense_vehicle_archive_guard BEFORE INSERT ON expense
  FOR EACH ROW WHEN (NEW.category <> 'finance')
  EXECUTE FUNCTION assert_vehicle_not_archived('spent_on');

CREATE TRIGGER incident_vehicle_archive_guard BEFORE INSERT ON incident
  FOR EACH ROW EXECUTE FUNCTION assert_vehicle_not_archived('occurred_on');

CREATE TRIGGER day_record_vehicle_archive_guard BEFORE INSERT ON day_record
  FOR EACH ROW EXECUTE FUNCTION assert_vehicle_not_archived('business_date');

-- Attached by hand and verified by name in
-- api/tests/integration/vehicle-archive-guard.test.ts, not derived from the
-- catalogue as 0031's are. "Has a vehicle_id" is the wrong membership test
-- here: obligation, write_off and odometer_reading have one and must stay
-- open. Which tables are new work is a judgement, so it is written down.
