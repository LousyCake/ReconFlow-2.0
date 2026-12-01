import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull().defaultNow();

export const severityEnum = pgEnum("severity", ["critical", "high", "medium", "low", "info"]);
export const confidenceEnum = pgEnum("confidence", ["confirmed", "firm", "tentative"]);
export const scanStatusEnum = pgEnum("scan_status", ["queued", "running", "completed", "failed", "cancelled"]);
export const jobStatusEnum = pgEnum("job_status", ["queued", "running", "done", "failed", "cancelled"]);
export const findingStatusEnum = pgEnum("finding_status", ["open", "accepted_risk", "false_positive", "resolved"]);
export const assetStatusEnum = pgEnum("asset_status", ["discovered", "resolved", "verified", "inferred"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("admin"),
  createdAt: created(),
  lastLoginAt: ts("last_login_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 of the session token; the raw token only lives in the cookie. */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    csrfToken: text("csrf_token").notNull(),
    createdAt: created(),
    expiresAt: ts("expires_at").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const scopes = pgTable(
  "scopes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rootDomains: text("root_domains").array().notNull(),
    excludedHosts: text("excluded_hosts").array().notNull().default(sql`'{}'::text[]`),
    allowedCidrs: text("allowed_cidrs").array().notNull().default(sql`'{}'::text[]`),
    httpPorts: integer("http_ports").array().notNull().default(sql`'{80,443}'::int[]`),
    /** Operator's statement of authorization (who approved, reference). Required. */
    authorizationNote: text("authorization_note").notNull(),
    authorizedAt: ts("authorized_at").notNull(),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("scopes_owner_idx").on(t.ownerId)],
);

export const scans = pgTable(
  "scans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scopeId: uuid("scope_id").notNull().references(() => scopes.id, { onDelete: "cascade" }),
    status: scanStatusEnum("status").notNull().default("queued"),
    /** ScanConfig: modules, ports, limits. Snapshot of scope is stored too for reproducibility. */
    config: jsonb("config").notNull(),
    progress: integer("progress").notNull().default(0),
    stage: text("stage").notNull().default("queued"),
    stats: jsonb("stats").notNull().default({}),
    error: text("error"),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    retryOf: uuid("retry_of"),
    createdAt: created(),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("scans_owner_created_idx").on(t.ownerId, t.createdAt), index("scans_scope_idx").on(t.scopeId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scanId: uuid("scan_id").notNull().references(() => scans.id, { onDelete: "cascade" }),
    status: jobStatusEnum("status").notNull().default("queued"),
    /** Prevents two active jobs for the same scope. */
    dedupeKey: text("dedupe_key").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(2),
    runAt: ts("run_at").notNull().defaultNow(),
    lockedBy: text("locked_by"),
    leaseUntil: ts("lease_until"),
    lastError: text("last_error"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("jobs_active_dedupe_idx").on(t.dedupeKey).where(sql`status in ('queued','running')`),
    index("jobs_claim_idx").on(t.status, t.runAt),
  ],
);

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scopeId: uuid("scope_id").notNull().references(() => scopes.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    value: text("value").notNull(),
    status: assetStatusEnum("status").notNull(),
    sources: text("sources").array().notNull().default(sql`'{}'::text[]`),
    /** records, addresses, relations, http, tls, ports, technologies */
    data: jsonb("data").notNull().default({}),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    firstSeen: ts("first_seen").notNull().defaultNow(),
    lastSeen: ts("last_seen").notNull().defaultNow(),
    lastScanId: uuid("last_scan_id"),
  },
  (t) => [uniqueIndex("assets_scope_kind_value_idx").on(t.scopeId, t.kind, t.value), index("assets_owner_idx").on(t.ownerId)],
);

export const scanAssets = pgTable(
  "scan_assets",
  {
    scanId: uuid("scan_id").notNull().references(() => scans.id, { onDelete: "cascade" }),
    assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    isNew: boolean("is_new").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.scanId, t.assetId] })],
);

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scopeId: uuid("scope_id").notNull().references(() => scopes.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    checkId: text("check_id").notNull(),
    title: text("title").notNull(),
    severity: severityEnum("severity").notNull(),
    confidence: confidenceEnum("confidence").notNull(),
    asset: text("asset").notNull(),
    location: text("location"),
    detectionMethod: text("detection_method").notNull(),
    description: text("description").notNull(),
    remediation: text("remediation").notNull(),
    evidence: jsonb("evidence").notNull(),
    references: jsonb("references").notNull().default([]),
    status: findingStatusEnum("status").notNull().default("open"),
    statusNote: text("status_note"),
    firstSeen: ts("first_seen").notNull().defaultNow(),
    lastSeen: ts("last_seen").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
    lastScanId: uuid("last_scan_id"),
    occurrences: integer("occurrences").notNull().default(1),
  },
  (t) => [
    uniqueIndex("findings_scope_key_idx").on(t.scopeId, t.key),
    index("findings_owner_sev_idx").on(t.ownerId, t.severity),
  ],
);

export const scanFindings = pgTable(
  "scan_findings",
  {
    scanId: uuid("scan_id").notNull().references(() => scans.id, { onDelete: "cascade" }),
    findingId: uuid("finding_id").notNull().references(() => findings.id, { onDelete: "cascade" }),
    isNew: boolean("is_new").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.scanId, t.findingId] })],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: created(),
    userId: uuid("user_id"),
    action: text("action").notNull(),
    target: text("target"),
    ip: text("ip"),
    details: jsonb("details").notNull().default({}),
  },
  (t) => [index("audit_at_idx").on(t.at)],
);

export const settings = pgTable("settings", {
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }).primaryKey(),
  value: jsonb("value").notNull().default({}),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});
