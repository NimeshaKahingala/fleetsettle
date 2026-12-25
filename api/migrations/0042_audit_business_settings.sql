-- 0042_audit_business_settings.sql
--
-- GAP-242, DM D-23. FL F-1.13 lets an owner change four figures on
-- business_settings, one of them money: the auto-waive threshold. Until now
-- nothing recorded who changed one, or what it used to be, so F-8.6 could not
-- answer "who raised the waiver limit before this run of waivers?".
--
-- Why not write_audit_log() (0002), as 0010 and 0041 attached it: that
-- function reads NEW.id, and this table's primary key is business_id. Attached
-- here it would raise 'record "new" has no field "id"' on every write,
-- including the one that creates a business.
--
-- Why a second function rather than teaching the shared one to fall back to
-- business_id: write_audit_log() serves every money table, and today a table
-- without an id fails loudly on its first write. A fallback would turn that
-- into a trail quietly filed under the wrong key. 0030's
-- write_platform_admin_audit() is the precedent for a purpose-built writer
-- that reuses audit_actor().
--
-- record_id is the business_id: one settings row per business, so the
-- business is the record. No 'void' branch, because the table has no voided_at.
--
-- An UPDATE that changes nothing writes no entry, the same as F-1.12's edits:
-- "changed from 30 to 30" is noise in a trail read to settle an argument.
--
-- Deliberately NOT in assert_period_open()'s array: settings are not a money
-- fact and post to no period. api/scripts/assert-no-trigger-drift.sql checks
-- only tables carrying posted_period_id, so it is unaffected.
--
-- Rows that already exist have no insert entry; their trail starts at the
-- first change, whose before_json carries the figures as they stood.

CREATE OR REPLACE FUNCTION write_business_settings_audit() RETURNS trigger AS $$
DECLARE
  before jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN
      RETURN NULL;
    END IF;
    before := to_jsonb(OLD);
  END IF;

  INSERT INTO audit_log (
    business_id, table_name, record_id, action, changed_by, before_json, after_json
  ) VALUES (
    NEW.business_id, TG_TABLE_NAME, NEW.business_id, lower(TG_OP), audit_actor(),
    before, to_jsonb(NEW)
  );

  RETURN NULL;  -- AFTER trigger; the return value is discarded
END $$ LANGUAGE plpgsql;

CREATE TRIGGER business_settings_audit
  AFTER INSERT OR UPDATE ON business_settings
  FOR EACH ROW EXECUTE FUNCTION write_business_settings_audit();
