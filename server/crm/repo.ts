import fs from "node:fs";
import path from "node:path";
import { and, eq, type SQL } from "drizzle-orm";
import * as schema from "../../drizzle/schema";
import { getDb } from "../db";

/**
 * Storage abstraction for the CRM. Two implementations:
 *  - MySQL through Drizzle when DATABASE_URL is set (production / Manus preview).
 *  - An in-memory store persisted to a JSON file otherwise, so the whole product
 *    (including automations) runs locally with no database.
 * Business logic lives in the service layer and only uses these primitives.
 */
export const TABLES = {
  users: schema.users,
  salesProfiles: schema.salesProfiles,
  localities: schema.localities,
  localityAliases: schema.localityAliases,
  localityAssignments: schema.localityAssignments,
  properties: schema.properties,
  leadSources: schema.leadSources,
  leads: schema.leads,
  leadPropertyMatches: schema.leadPropertyMatches,
  leadActivities: schema.leadActivities,
  tasks: schema.tasks,
  siteVisits: schema.siteVisits,
  notifications: schema.notifications,
  auditLogs: schema.auditLogs,
  automationRules: schema.automationRules,
  automationRuns: schema.automationRuns,
  messageTemplates: schema.messageTemplates,
  outboundMessages: schema.outboundMessages,
  appSettings: schema.appSettings,
  userCredentials: schema.userCredentials,
} as const;

export type TableName = keyof typeof TABLES;
export type Row<T extends TableName> = (typeof TABLES)[T]["$inferSelect"];
export type NewRow<T extends TableName> = (typeof TABLES)[T]["$inferInsert"];

export interface Repo {
  readonly kind: "mysql" | "memory";
  all<T extends TableName>(table: T, where?: Partial<Row<T>>): Promise<Row<T>[]>;
  get<T extends TableName>(table: T, id: number): Promise<Row<T> | undefined>;
  insert<T extends TableName>(table: T, values: NewRow<T>): Promise<Row<T>>;
  update<T extends TableName>(table: T, id: number, patch: Partial<Row<T>>): Promise<Row<T>>;
  remove<T extends TableName>(table: T, id: number): Promise<void>;
}

// Column defaults mirrored from the schema for the in-memory store.
const DEFAULTS: Partial<Record<TableName, Record<string, unknown>>> = {
  users: { role: "user", name: null, email: null, loginMethod: null, teamRole: null },
  salesProfiles: { isActive: true, maxOpenLeads: 40, phone: null, email: null, team: null, designation: null },
  localities: { city: "Hyderabad", isActive: true, zone: null, latitude: null, longitude: null },
  localityAssignments: { priority: 1, routingMode: "least_loaded", isActive: true, lastAssignedAt: null, assignedCount: 0 },
  properties: { status: "active", developerName: null, address: null, configuration: null, areaMinSqft: null, areaMaxSqft: null, totalUnits: null, availableUnits: null, possessionDate: null, description: null, latitude: null, longitude: null },
  leadSources: { isActive: true, campaignName: null },
  leads: {
    email: null, companyName: null, leadType: "buyer", sourceId: null, sourceReference: null, localityId: null, preferredLocalityText: null,
    propertyType: null, configuration: null, minBudget: null, maxBudget: null, purchaseTimeline: "unknown", status: "new", score: 0,
    assignedTo: null, assignmentRuleId: null, assignmentReason: null, statusReason: null, estimatedValue: null, nextFollowUpAt: null,
    firstContactedAt: null, qualifiedAt: null, closedAt: null, lostReason: null, notes: null, nextAction: null, nextActionType: null,
    temperature: "warm", tags: null, utmSource: null, utmCampaign: null, duplicateCount: 0, contactAttempts: 0, nurtureStep: 0,
    firstResponseDueAt: null, lastActivityAt: null, consentToContact: true, consentCapturedAt: null,
  },
  leadPropertyMatches: { matchScore: 0, matchReason: null, isShortlisted: false },
  leadActivities: { performedBy: null, subject: null, body: null, previousStatus: null, newStatus: null, metadata: null },
  tasks: { leadId: null, propertyId: null, taskType: "follow_up", description: null, priority: "medium", status: "open", completedAt: null, completedBy: null },
  siteVisits: { meetingPoint: null, status: "scheduled", outcome: null, feedback: null, reminderSentAt: null, completedAt: null },
  notifications: { leadId: null, readAt: null },
  auditLogs: { actorUserId: null, beforeData: null, afterData: null, ipAddress: null },
  automationRules: { description: null, isActive: true, sortOrder: 100, runCount: 0, lastRunAt: null },
  automationRuns: { ruleId: null, leadId: null, dedupeKey: null, detail: null },
  messageTemplates: { subject: null, providerTemplate: null, providerParams: null, isActive: true },
  outboundMessages: { templateId: null, subject: null, status: "queued", provider: null, providerMessageId: null, error: null, triggeredBy: null, sentAt: null },
  userCredentials: {},
};

const DATE_KEY = /(At|Date)$/;

/** Shared clock (service re-exports it) so replayed/backdated writes get consistent timestamps. */
export const repoClock = { now: () => new Date() };

export class MemoryRepo implements Repo {
  readonly kind = "memory" as const;
  private data: Record<string, Record<string, unknown>[]> = {};
  private seq: Record<string, number> = {};
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(private file?: string) {
    if (file && fs.existsSync(file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"), (key, value) =>
          typeof value === "string" && DATE_KEY.test(key) && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : value,
        );
        this.data = raw.data ?? {};
        this.seq = raw.seq ?? {};
      } catch (error) {
        console.warn("[CRM] Could not read demo data file, starting fresh:", (error as Error).message);
      }
    }
  }

  private rows(table: string) {
    return (this.data[table] ??= []);
  }

  private persist() {
    if (!this.file) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        fs.mkdirSync(path.dirname(this.file!), { recursive: true });
        fs.writeFileSync(this.file!, JSON.stringify({ data: this.data, seq: this.seq }));
      } catch (error) {
        console.warn("[CRM] Could not save demo data:", (error as Error).message);
      }
    }, 300);
  }

  async all<T extends TableName>(table: T, where?: Partial<Row<T>>): Promise<Row<T>[]> {
    const entries = where ? Object.entries(where).filter(([, v]) => v !== undefined) : [];
    return this.rows(table)
      .filter((row) => entries.every(([k, v]) => row[k] === v))
      .map((row) => ({ ...row })) as Row<T>[];
  }

  async get<T extends TableName>(table: T, id: number) {
    const row = this.rows(table).find((r) => r.id === id);
    return row ? ({ ...row } as Row<T>) : undefined;
  }

  async insert<T extends TableName>(table: T, values: NewRow<T>): Promise<Row<T>> {
    const id = (this.seq[table] = (this.seq[table] ?? 0) + 1);
    const now = repoClock.now();
    const row: Record<string, unknown> = { ...(DEFAULTS[table] ?? {}), createdAt: now, updatedAt: now, ...values, id };
    if (table === "users" && !row.lastSignedIn) row.lastSignedIn = now;
    this.rows(table).push(row);
    this.persist();
    return { ...row } as Row<T>;
  }

  async update<T extends TableName>(table: T, id: number, patch: Partial<Row<T>>): Promise<Row<T>> {
    const row = this.rows(table).find((r) => r.id === id);
    if (!row) throw new Error(`${table} #${id} not found`);
    Object.assign(row, patch, "updatedAt" in row ? { updatedAt: repoClock.now() } : {});
    this.persist();
    return { ...row } as Row<T>;
  }

  async remove<T extends TableName>(table: T, id: number) {
    this.data[table] = this.rows(table).filter((r) => r.id !== id);
    this.persist();
  }
}

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export class MysqlRepo implements Repo {
  readonly kind = "mysql" as const;
  constructor(private db: Db) {}

  private whereOf(table: TableName, where?: Record<string, unknown>): SQL | undefined {
    if (!where) return undefined;
    const t = TABLES[table] as unknown as Record<string, any>;
    const parts = Object.entries(where)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => eq(t[k], v as never));
    return parts.length ? and(...parts) : undefined;
  }

  async all<T extends TableName>(table: T, where?: Partial<Row<T>>) {
    const q = this.db.select().from(TABLES[table] as any);
    const w = this.whereOf(table, where as Record<string, unknown>);
    return (await (w ? q.where(w) : q)) as Row<T>[];
  }

  async get<T extends TableName>(table: T, id: number) {
    const t = TABLES[table] as any;
    const rows = await this.db.select().from(t).where(eq(t.id, id)).limit(1);
    return rows[0] as Row<T> | undefined;
  }

  async insert<T extends TableName>(table: T, values: NewRow<T>) {
    const t = TABLES[table] as any;
    const withTime = "createdAt" in t && !(values as Record<string, unknown>).createdAt ? { ...values, createdAt: repoClock.now() } : values;
    const [res] = (await this.db.insert(t).values(withTime as any)) as unknown as [{ insertId: number }];
    const row = await this.get(table, Number(res.insertId));
    if (!row) throw new Error(`Insert into ${table} could not be read back`);
    return row;
  }

  async update<T extends TableName>(table: T, id: number, patch: Partial<Row<T>>) {
    const t = TABLES[table] as any;
    const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => k !== "id" && v !== undefined));
    if (Object.keys(clean).length) await this.db.update(t).set(clean).where(eq(t.id, id));
    const row = await this.get(table, id);
    if (!row) throw new Error(`${table} #${id} not found`);
    return row;
  }

  async remove<T extends TableName>(table: T, id: number) {
    const t = TABLES[table] as any;
    await this.db.delete(t).where(eq(t.id, id));
  }
}

let repoPromise: Promise<Repo> | null = null;

export function getRepo(): Promise<Repo> {
  repoPromise ??= (async () => {
    const db = process.env.DATABASE_URL ? await getDb() : null;
    if (db) return new MysqlRepo(db);
    const file = process.env.CRM_DEMO_DATA_FILE ?? path.resolve(process.cwd(), ".data", "crm-demo.json");
    return new MemoryRepo(process.env.NODE_ENV === "test" ? undefined : file);
  })();
  return repoPromise;
}

/** Tests inject their own store. */
export function setRepo(repo: Repo) {
  repoPromise = Promise.resolve(repo);
}
