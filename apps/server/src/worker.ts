import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { eq } from "drizzle-orm";
import { GuardError } from "@reconflow/core";
import { scans, type Db } from "@reconflow/db";
import { claimJob, failJob, finishJob, heartbeat, recoverStaleJobs, type ClaimedJob } from "./queue.js";
import { runScan, type RunnerDeps } from "./scan/runner.js";

interface Logger {
  info: (o: object, msg?: string) => void;
  warn: (o: object, msg?: string) => void;
  error: (o: object, msg?: string) => void;
}

/** Safe, operator-facing error text (no stack traces, no internals). */
function publicError(err: unknown): string {
  if (err instanceof GuardError) return err.message;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.split("\n")[0]!.slice(0, 300);
}

export class ScanWorker {
  readonly id = `${hostname()}:${process.pid}:${randomBytes(3).toString("hex")}`;
  private readonly running = new Map<string, AbortController>();
  private timers: NodeJS.Timeout[] = [];
  private busy = false;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
    private readonly deps: RunnerDeps = {},
    private readonly maxConcurrent = 1,
  ) {}

  async start(): Promise<void> {
    const rec = await recoverStaleJobs(this.db);
    if (rec.requeued || rec.failed) this.log.warn(rec, "recovered interrupted scan jobs");
    this.timers.push(setInterval(() => void this.tick(), 1000));
    this.timers.push(setInterval(() => void recoverStaleJobs(this.db).catch(() => undefined), 30_000));
  }

  async stop(): Promise<void> {
    this.timers.forEach(clearInterval);
    this.timers = [];
    for (const ac of this.running.values()) ac.abort();
  }

  /** Abort a running scan in this process (the DB flag covers other processes). */
  cancel(scanId: string): boolean {
    const ac = this.running.get(scanId);
    ac?.abort();
    return !!ac;
  }

  private async tick(): Promise<void> {
    if (this.busy || this.running.size >= this.maxConcurrent) return;
    this.busy = true;
    try {
      const job = await claimJob(this.db, this.id);
      if (job) void this.process(job);
    } catch (err) {
      this.log.error({ err: publicError(err) }, "job claim failed");
    } finally {
      this.busy = false;
    }
  }

  /** Claim and fully process one job (used by tests and the CLI). */
  async runOnce(): Promise<boolean> {
    const job = await claimJob(this.db, this.id);
    if (!job) return false;
    await this.process(job);
    return true;
  }

  private async process(job: ClaimedJob): Promise<void> {
    const ac = new AbortController();
    this.running.set(job.scan_id, ac);
    const hb = setInterval(async () => {
      try {
        await heartbeat(this.db, job.id, this.id);
        const [s] = await this.db.select({ c: scans.cancelRequested }).from(scans).where(eq(scans.id, job.scan_id));
        if (s?.c) ac.abort();
      } catch {
        /* next beat retries */
      }
    }, 2000);

    try {
      this.log.info({ scanId: job.scan_id, attempt: job.attempts }, "scan started");
      await runScan(this.db, job.scan_id, ac.signal, this.deps);
      await finishJob(this.db, job.id, "done");
      this.log.info({ scanId: job.scan_id }, "scan completed");
    } catch (err) {
      if (ac.signal.aborted || (err instanceof GuardError && err.code === "CANCELLED")) {
        await finishJob(this.db, job.id, "cancelled");
        await this.db
          .update(scans)
          .set({ status: "cancelled", stage: "cancelled", finishedAt: new Date() })
          .where(eq(scans.id, job.scan_id));
        this.log.info({ scanId: job.scan_id }, "scan cancelled");
      } else {
        const message = publicError(err);
        const requeued = await failJob(this.db, job, message);
        await this.db
          .update(scans)
          .set(
            requeued
              ? { status: "queued", stage: `retrying after error: ${message}` }
              : { status: "failed", stage: "failed", error: message, finishedAt: new Date() },
          )
          .where(eq(scans.id, job.scan_id));
        this.log.warn({ scanId: job.scan_id, requeued, err: message }, "scan failed");
      }
    } finally {
      clearInterval(hb);
      this.running.delete(job.scan_id);
    }
  }
}
