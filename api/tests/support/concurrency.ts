import { sql } from "drizzle-orm";
import type { Tx } from "../../src/db/client.js";

/**
 * Settled and re-thrown as a value, so `Promise.all` reports both outcomes
 * rather than the first rejection — the shape every two-real-connections
 * race test in this suite needs (`gap-178-concurrency.test.ts` first, this
 * is that same helper named once rather than redefined per file).
 */
export async function outcome<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; err: unknown }> {
  try {
    return { ok: true, value: await run() };
  } catch (err) {
    return { ok: false, err };
  }
}

/** Until somebody is waiting for this transaction. Nobody can be on one connection, so not for ever. */
export async function somebodyWaits(tx: Tx): Promise<void> {
  for (let tries = 0; tries < 20; tries += 1) {
    const { rows } = await tx.execute(
      sql`SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
