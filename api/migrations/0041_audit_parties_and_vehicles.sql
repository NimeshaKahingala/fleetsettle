-- 0041_audit_parties_and_vehicles.sql
--
-- GAP-239. F-8.5: "non-money fields may be edited with the change captured in
-- the audit trail (F-8.6)." Until now `driver`, `customer` and `vehicle` had no
-- writer that ever changed a name, a number or a registration, so the gap in
-- their audit coverage was harmless. GAP-239 adds that writer
-- (PATCH /api/driver|customer|vehicle/{id}); without this migration a mistyped
-- NIC corrected today would leave no record of what it used to say, or who
-- changed it.
--
-- write_audit_log() (0002) attaches itself to every table carrying
-- posted_period_id, discovered once from the catalogue. None of these three is
-- a money table and none carries that column, so the loop never covered them —
-- the same reason 0010 attached business_member_audit by hand and 0032
-- attached loan_payment_audit by hand. The function reads only NEW.business_id
-- and NEW.id, both NOT NULL on all three tables.
--
-- Deliberately NOT added to assert_period_open()'s array: these are master
-- data, not money facts. Editing a driver's name in December must still be
-- possible after November has closed, and nothing about the edit posts to a
-- period. api/scripts/assert-no-trigger-drift.sql checks only tables carrying
-- posted_period_id, so it is unaffected.
--
-- INSERT is covered as well as UPDATE, the same as every other audited table:
-- "who created it" is half of F-8.6's own question. Rows created before this
-- migration simply have no insert entry — the trail begins here, and the
-- audit-log route already returns an empty list for "no history yet".
--
-- Archiving (F-1.11) sets `voided_at` on driver/customer, which
-- write_audit_log() already classifies as action 'void'; unarchive and every
-- edit are 'update'. A vehicle's archive is a `lifecycle` change, so it is an
-- 'update' too — the before/after snapshot still says exactly what moved.

CREATE TRIGGER driver_audit
  AFTER INSERT OR UPDATE ON driver
  FOR EACH ROW EXECUTE FUNCTION write_audit_log();

CREATE TRIGGER customer_audit
  AFTER INSERT OR UPDATE ON customer
  FOR EACH ROW EXECUTE FUNCTION write_audit_log();

CREATE TRIGGER vehicle_audit
  AFTER INSERT OR UPDATE ON vehicle
  FOR EACH ROW EXECUTE FUNCTION write_audit_log();
