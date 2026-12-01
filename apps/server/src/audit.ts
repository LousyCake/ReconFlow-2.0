import { auditLog, type Db } from "@reconflow/db";

export async function audit(
  db: Db,
  entry: { userId?: string | null; action: string; target?: string | null; ip?: string | null; details?: Record<string, unknown> },
): Promise<void> {
  await db.insert(auditLog).values({
    userId: entry.userId ?? null,
    action: entry.action,
    target: entry.target ?? null,
    ip: entry.ip ?? null,
    details: entry.details ?? {},
  });
}
