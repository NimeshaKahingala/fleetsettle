-- 0048_lease_day_exception_copied_from.sql
--
-- GAP-337. A driver change copies the skipped days to the daily lease it opens
-- (F-4.7), and undoing a skip undoes the copies too. The copy was looked for by
-- vehicle and date, so a skip somebody had made separately on a later daily
-- lease was undone as well, and a day that was called off came back. A copy now
-- names the skip it was made from, and the undo follows only that.
--
-- NULL is a skip somebody made, on that daily lease. So is every row already
-- here, and that is deliberate: a copy made before this column is not told
-- apart from a separate skip by anything stored, so it is not guessed at.
-- Undoing its original leaves it in place. The day stays skipped, is listed on
-- the vehicle's screen, and is undone there: no money is asked for by mistake.
-- The same goes for a copy made after this file runs by a Worker deployed
-- before it, which does not know the column.
--
-- Unique, because a skip is carried once at most: the change that carries it
-- ends its daily lease before that day, and a last day only ever moves earlier.
-- The index is also how the undo finds the copy.
--
-- Not a money table before or after: no posted_period_id, so it stays outside
-- the assert_period_open() list (0018).
ALTER TABLE lease_day_exception
  ADD COLUMN copied_from_id uuid REFERENCES lease_day_exception(id);

CREATE UNIQUE INDEX lease_day_exception_copied_from_id_key
  ON lease_day_exception (copied_from_id)
  WHERE copied_from_id IS NOT NULL;
