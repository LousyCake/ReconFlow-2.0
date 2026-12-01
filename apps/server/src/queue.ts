import { and, eq, sql } from "drizzle-orm";
import { jobs, scans, type Db } from "@reconflow/db";

export class DuplicateJobError extends Error {
  constructor() {
    super("A scan for this scope is already queued or running");
  }
}

const LEASE_SECONDS = 60;
const rows = <T>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

export async function enqueueScan(db: Db, scanId: string, scopeId: string): Promise<void> {
  try {
    await db.insert(jobs).values({ scanId, dedupeKey: `scope:${scopeId}` });
  } catch (err) {
    const code = (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") throw new DuplicateJobError();
    throw err;
  }
}

export interface ClaimedJob {
  id: string;
  scan_id: string;
  attempts: number;
  max_attempts: number;
}

/** Atomically claim the next runnable job (FOR UPDATE SKIP LOCKED allows multiple workers). */
export async function claimJob(db: Db, workerId: string): Promise<ClaimedJob | null> {
  const res = await db.execute(sql`
    UPDATE jobs SET status = 'running', locked_by = ${workerId},
      lease_until = now() + make_interval(secs => ${LEASE_SECONDS}),
      attempts = attempts + 1, updated_at = now()
    WHERE id = (
      SELECT id FROM jobs WHERE status = 'queued' AND run_at <= now()
      ORDER BY run_at, created_at LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING id, scan_id, attempts, max_attempts`);
  return rows<ClaimedJob>(res)[0] ?? null;
}

export async function heartbeat(db: Db, jobId: string, workerId: string): Promise<void> {
  await db.execute(sql`UPDATE jobs SET lease_until = now() + make_interval(secs => ${LEASE_SECONDS}), updated_at = now()
    WHERE id = ${jobId} AND locked_by = ${workerId} AND status = 'running'`);
}

export async function finishJob(db: Db, jobId: string, status: "done" | "cancelled"): Promise<void> {
  await db.update(jobs).set({ status, leaseUntil: null, updatedAt: new Date() }).where(eq(jobs.id, jobId));
}

/** Retry with backoff if attempts remain; otherwise mark failed. Returns true if requeued. */
export async function failJob(db: Db, job: ClaimedJob, error: string): Promise<boolean> {
  const retry = job.attempts < job.max_attempts;
  await db
    .update(jobs)
    .set({
      status: retry ? "queued" : "failed",
      lastError: error.slice(0, 2000),
      leaseUntil: null,
      lockedBy: null,
      runAt: new Date(Date.now() + (retry ? 15_000 * job.attempts : 0)),
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, job.id));
  return retry;
}

/**
 * Crash recovery: jobs whose lease expired (worker died) are requeued, or failed when out of attempts.
 * Their scans are reset so the UI never shows a "running" scan that nothing is executing.
 */
export async function recoverStaleJobs(db: Db): Promise<{ requeued: number; failed: number }> {
  const requeued = rows<{ scan_id: string }>(
    await db.execute(sql`UPDATE jobs SET status = 'queued', locked_by = NULL, lease_until = NULL, run_at = now(), updated_at = now(),
      last_error = 'worker lease expired (process restart?)'
      WHERE status = 'running' AND lease_until < now() AND attempts < max_attempts RETURNING scan_id`),
  );
  const failed = rows<{ scan_id: string }>(
    await db.execute(sql`UPDATE jobs SET status = 'failed', lease_until = NULL, updated_at = now(),
      last_error = 'worker lease expired and no attempts left'
      WHERE status = 'running' AND lease_until < now() AND attempts >= max_attempts RETURNING scan_id`),
  );
  for (const r of requeued) {
    await db.update(scans).set({ status: "queued", stage: "requeued after interruption", progress: 0 }).where(eq(scans.id, r.scan_id));
  }
  for (const r of failed) {
    await db
      .update(scans)
      .set({ status: "failed", error: "Scan interrupted repeatedly; giving up", finishedAt: new Date() })
      .where(eq(scans.id, r.scan_id));
  }
  return { requeued: requeued.length, failed: failed.length };
}

/** Cancel a job that has not started yet. Returns true if it was still queued. */
export async function cancelQueuedJob(db: Db, scanId: string): Promise<boolean> {
  const res = await db
    .update(jobs)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(jobs.scanId, scanId), eq(jobs.status, "queued")))
    .returning({ id: jobs.id });
  return res.length > 0;
}
