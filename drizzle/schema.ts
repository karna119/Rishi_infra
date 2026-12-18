import {
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Manus user table. Keep openId because the supplied OAuth/session helpers use it.
 * Application roles are separate from the Manus team role.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  teamRole: varchar("teamRole", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

/** Sales-team profile and routing capacity for each application user. */
export const salesProfiles = mysqlTable(
  "sales_profiles",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    displayName: varchar("displayName", { length: 150 }).notNull(),
    phone: varchar("phone", { length: 30 }),
    email: varchar("email", { length: 320 }),
    team: varchar("team", { length: 100 }),
    designation: varchar("designation", { length: 100 }),
    isActive: boolean("isActive").default(true).notNull(),
    maxOpenLeads: int("maxOpenLeads").default(40).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("sales_profiles_user_unique").on(table.userId),
    index("sales_profiles_active_idx").on(table.isActive),
  ],
);

/** Canonical Hyderabad locality list. */
export const localities = mysqlTable(
  "localities",
  {
    id: int("id").autoincrement().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    city: varchar("city", { length: 100 }).default("Hyderabad").notNull(),
    zone: varchar("zone", { length: 100 }),
    latitude: decimal("latitude", { precision: 10, scale: 7 }),
    longitude: decimal("longitude", { precision: 10, scale: 7 }),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("localities_name_city_unique").on(table.name, table.city)],
);

/** Alternate spellings from portals, ads, forms, and WhatsApp messages. */
export const localityAliases = mysqlTable(
  "locality_aliases",
  {
    id: int("id").autoincrement().primaryKey(),
    localityId: int("localityId").notNull().references(() => localities.id, { onDelete: "cascade" }),
    alias: varchar("alias", { length: 120 }).notNull(),
    normalizedAlias: varchar("normalizedAlias", { length: 120 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("locality_aliases_normalized_unique").on(table.normalizedAlias),
    index("locality_aliases_locality_idx").on(table.localityId),
  ],
);

/** Locality-based lead routing rules. Lower priority numbers win. */
export const localityAssignments = mysqlTable(
  "locality_assignments",
  {
    id: int("id").autoincrement().primaryKey(),
    localityId: int("localityId").notNull().references(() => localities.id, { onDelete: "cascade" }),
    salesProfileId: int("salesProfileId").notNull().references(() => salesProfiles.id, { onDelete: "cascade" }),
    priority: int("priority").default(1).notNull(),
    routingMode: mysqlEnum("routingMode", ["round_robin", "least_loaded", "direct"]).default("least_loaded").notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    lastAssignedAt: timestamp("lastAssignedAt"),
    assignedCount: int("assignedCount").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("locality_assignments_unique").on(table.localityId, table.salesProfileId),
    index("locality_assignments_lookup_idx").on(table.localityId, table.isActive, table.priority),
  ],
);

/** Property projects and individual inventory units. */
export const properties = mysqlTable(
  "properties",
  {
    id: int("id").autoincrement().primaryKey(),
    projectName: varchar("projectName", { length: 200 }).notNull(),
    developerName: varchar("developerName", { length: 150 }),
    propertyType: mysqlEnum("propertyType", ["apartment", "villa", "plot", "commercial", "office", "retail", "land"]).notNull(),
    localityId: int("localityId").notNull().references(() => localities.id),
    address: text("address"),
    configuration: varchar("configuration", { length: 100 }),
    minPrice: decimal("minPrice", { precision: 14, scale: 2 }).notNull(),
    maxPrice: decimal("maxPrice", { precision: 14, scale: 2 }).notNull(),
    areaMinSqft: int("areaMinSqft"),
    areaMaxSqft: int("areaMaxSqft"),
    totalUnits: int("totalUnits"),
    availableUnits: int("availableUnits"),
    possessionDate: timestamp("possessionDate"),
    status: mysqlEnum("status", ["active", "sold_out", "paused", "archived"]).default("active").notNull(),
    description: text("description"),
    latitude: decimal("latitude", { precision: 10, scale: 7 }),
    longitude: decimal("longitude", { precision: 10, scale: 7 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("properties_locality_idx").on(table.localityId, table.status),
    index("properties_price_idx").on(table.minPrice, table.maxPrice),
  ],
);

/** Marketing and acquisition channels. */
export const leadSources = mysqlTable(
  "lead_sources",
  {
    id: int("id").autoincrement().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    sourceType: mysqlEnum("sourceType", ["website", "google_ads", "meta_ads", "property_portal", "whatsapp", "phone", "referral", "walk_in", "import", "other"]).notNull(),
    campaignName: varchar("campaignName", { length: 150 }),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("lead_sources_name_unique").on(table.name)],
);

/** Main buyer, investor, tenant, or commercial enquiry record. */
export const leads = mysqlTable(
  "leads",
  {
    id: int("id").autoincrement().primaryKey(),
    publicId: varchar("publicId", { length: 32 }).notNull(),
    fullName: varchar("fullName", { length: 150 }).notNull(),
    phone: varchar("phone", { length: 30 }).notNull(),
    normalizedPhone: varchar("normalizedPhone", { length: 30 }).notNull(),
    email: varchar("email", { length: 320 }),
    companyName: varchar("companyName", { length: 200 }),
    leadType: mysqlEnum("leadType", ["buyer", "investor", "tenant", "commercial"]).default("buyer").notNull(),
    sourceId: int("sourceId").references(() => leadSources.id, { onDelete: "set null" }),
    sourceReference: varchar("sourceReference", { length: 200 }),
    localityId: int("localityId").references(() => localities.id, { onDelete: "set null" }),
    preferredLocalityText: varchar("preferredLocalityText", { length: 150 }),
    propertyType: mysqlEnum("propertyType", ["apartment", "villa", "plot", "commercial", "office", "retail", "land"]),
    configuration: varchar("configuration", { length: 100 }),
    minBudget: decimal("minBudget", { precision: 14, scale: 2 }),
    maxBudget: decimal("maxBudget", { precision: 14, scale: 2 }),
    purchaseTimeline: mysqlEnum("purchaseTimeline", ["immediate", "within_30_days", "one_to_three_months", "three_to_six_months", "six_plus_months", "unknown"]).default("unknown").notNull(),
    status: mysqlEnum("status", ["new", "contacted", "qualified", "site_visit", "negotiation", "won", "lost", "nurture"]).default("new").notNull(),
    score: int("score").default(0).notNull(),
    assignedTo: int("assignedTo").references(() => salesProfiles.id, { onDelete: "set null" }),
    assignmentRuleId: int("assignmentRuleId").references(() => localityAssignments.id, { onDelete: "set null" }),
    assignmentReason: varchar("assignmentReason", { length: 255 }),
    statusReason: varchar("statusReason", { length: 255 }),
    estimatedValue: decimal("estimatedValue", { precision: 14, scale: 2 }),
    nextFollowUpAt: timestamp("nextFollowUpAt"),
    firstContactedAt: timestamp("firstContactedAt"),
    qualifiedAt: timestamp("qualifiedAt"),
    closedAt: timestamp("closedAt"),
    lostReason: varchar("lostReason", { length: 150 }),
    notes: text("notes"),
    nextAction: varchar("nextAction", { length: 255 }),
    nextActionType: mysqlEnum("nextActionType", ["call", "whatsapp", "email", "site_visit", "meeting", "follow_up", "document"]),
    temperature: mysqlEnum("temperature", ["hot", "warm", "cold"]).default("warm").notNull(),
    tags: json("tags").$type<string[]>(),
    utmSource: varchar("utmSource", { length: 120 }),
    utmCampaign: varchar("utmCampaign", { length: 150 }),
    duplicateCount: int("duplicateCount").default(0).notNull(),
    contactAttempts: int("contactAttempts").default(0).notNull(),
    nurtureStep: int("nurtureStep").default(0).notNull(),
    firstResponseDueAt: timestamp("firstResponseDueAt"),
    lastActivityAt: timestamp("lastActivityAt"),
    consentToContact: boolean("consentToContact").default(true).notNull(),
    consentCapturedAt: timestamp("consentCapturedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("leads_public_id_unique").on(table.publicId),
    index("leads_phone_idx").on(table.normalizedPhone),
    index("leads_assignment_idx").on(table.assignedTo, table.status),
    index("leads_locality_idx").on(table.localityId, table.status),
    index("leads_follow_up_idx").on(table.nextFollowUpAt, table.status),
    index("leads_source_idx").on(table.sourceId, table.createdAt),
  ],
);

/** Many-to-many matches between a lead and relevant property projects. */
export const leadPropertyMatches = mysqlTable(
  "lead_property_matches",
  {
    id: int("id").autoincrement().primaryKey(),
    leadId: int("leadId").notNull().references(() => leads.id, { onDelete: "cascade" }),
    propertyId: int("propertyId").notNull().references(() => properties.id, { onDelete: "cascade" }),
    matchScore: int("matchScore").default(0).notNull(),
    matchReason: varchar("matchReason", { length: 255 }),
    isShortlisted: boolean("isShortlisted").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("lead_property_matches_unique").on(table.leadId, table.propertyId),
    index("lead_property_matches_lead_idx").on(table.leadId, table.matchScore),
  ],
);

/** Calls, emails, WhatsApp messages, notes, meetings, and stage changes. */
export const leadActivities = mysqlTable(
  "lead_activities",
  {
    id: int("id").autoincrement().primaryKey(),
    leadId: int("leadId").notNull().references(() => leads.id, { onDelete: "cascade" }),
    performedBy: int("performedBy").references(() => salesProfiles.id, { onDelete: "set null" }),
    activityType: mysqlEnum("activityType", ["call", "email", "whatsapp", "meeting", "note", "stage_change", "assignment", "system"]).notNull(),
    subject: varchar("subject", { length: 200 }),
    body: text("body"),
    previousStatus: varchar("previousStatus", { length: 40 }),
    newStatus: varchar("newStatus", { length: 40 }),
    metadata: json("metadata"),
    activityAt: timestamp("activityAt").defaultNow().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("lead_activities_lead_idx").on(table.leadId, table.activityAt)],
);

/** Follow-up work items attached to a lead or property. */
export const tasks = mysqlTable(
  "tasks",
  {
    id: int("id").autoincrement().primaryKey(),
    leadId: int("leadId").references(() => leads.id, { onDelete: "cascade" }),
    propertyId: int("propertyId").references(() => properties.id, { onDelete: "set null" }),
    assignedTo: int("assignedTo").notNull().references(() => salesProfiles.id, { onDelete: "cascade" }),
    taskType: mysqlEnum("taskType", ["call", "email", "whatsapp", "site_visit", "meeting", "follow_up", "document"]).default("follow_up").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    dueAt: timestamp("dueAt").notNull(),
    priority: mysqlEnum("priority", ["low", "medium", "high", "urgent"]).default("medium").notNull(),
    status: mysqlEnum("status", ["open", "completed", "cancelled"]).default("open").notNull(),
    completedAt: timestamp("completedAt"),
    completedBy: int("completedBy").references(() => salesProfiles.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("tasks_assignee_due_idx").on(table.assignedTo, table.status, table.dueAt),
    index("tasks_lead_idx").on(table.leadId, table.status),
  ],
);

/** Scheduled property visits and their outcomes. */
export const siteVisits = mysqlTable(
  "site_visits",
  {
    id: int("id").autoincrement().primaryKey(),
    leadId: int("leadId").notNull().references(() => leads.id, { onDelete: "cascade" }),
    propertyId: int("propertyId").notNull().references(() => properties.id, { onDelete: "cascade" }),
    assignedTo: int("assignedTo").notNull().references(() => salesProfiles.id, { onDelete: "cascade" }),
    scheduledAt: timestamp("scheduledAt").notNull(),
    meetingPoint: varchar("meetingPoint", { length: 255 }),
    status: mysqlEnum("status", ["scheduled", "confirmed", "completed", "cancelled", "no_show", "rescheduled"]).default("scheduled").notNull(),
    outcome: mysqlEnum("outcome", ["interested", "needs_follow_up", "not_interested", "negotiation_started", "unknown"]),
    feedback: text("feedback"),
    reminderSentAt: timestamp("reminderSentAt"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("site_visits_schedule_idx").on(table.scheduledAt, table.status),
    index("site_visits_lead_idx").on(table.leadId),
  ],
);

/** In-app alerts for assignments, overdue follow-ups, visits, and stage changes. */
export const notifications = mysqlTable(
  "notifications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    leadId: int("leadId").references(() => leads.id, { onDelete: "cascade" }),
    notificationType: mysqlEnum("notificationType", ["lead_assigned", "follow_up_overdue", "site_visit_scheduled", "stage_changed", "sla_breach", "hot_lead", "inbound_message", "digest", "automation", "system"]).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    message: text("message").notNull(),
    readAt: timestamp("readAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("notifications_user_read_idx").on(table.userId, table.readAt, table.createdAt)],
);

/** Immutable audit trail for assignment and permission-sensitive changes. */
export const auditLogs = mysqlTable(
  "audit_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    actorUserId: int("actorUserId").references(() => users.id, { onDelete: "set null" }),
    entityType: varchar("entityType", { length: 50 }).notNull(),
    entityId: int("entityId").notNull(),
    action: varchar("action", { length: 80 }).notNull(),
    beforeData: json("beforeData"),
    afterData: json("afterData"),
    ipAddress: varchar("ipAddress", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("audit_logs_entity_idx").on(table.entityType, table.entityId, table.createdAt)],
);

/** Trigger → condition → action rules that run the desk automatically. */
export const automationRules = mysqlTable(
  "automation_rules",
  {
    id: int("id").autoincrement().primaryKey(),
    ruleKey: varchar("ruleKey", { length: 80 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    description: text("description"),
    trigger: mysqlEnum("trigger", ["lead_created", "re_enquiry", "status_changed", "visit_scheduled", "visit_upcoming", "visit_completed", "visit_no_show", "task_overdue", "sla_breached", "no_activity", "inbound_message"]).notNull(),
    conditions: json("conditions").$type<unknown[]>().notNull(),
    actions: json("actions").$type<unknown[]>().notNull(),
    isActive: boolean("isActive").default(true).notNull(),
    sortOrder: int("sortOrder").default(100).notNull(),
    runCount: int("runCount").default(0).notNull(),
    lastRunAt: timestamp("lastRunAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [uniqueIndex("automation_rules_key_unique").on(table.ruleKey), index("automation_rules_trigger_idx").on(table.trigger, table.isActive)],
);

/** Execution log; dedupeKey stops sweep rules firing twice for the same event. */
export const automationRuns = mysqlTable(
  "automation_runs",
  {
    id: int("id").autoincrement().primaryKey(),
    ruleId: int("ruleId").references(() => automationRules.id, { onDelete: "cascade" }),
    leadId: int("leadId").references(() => leads.id, { onDelete: "cascade" }),
    trigger: varchar("trigger", { length: 40 }).notNull(),
    dedupeKey: varchar("dedupeKey", { length: 160 }),
    status: mysqlEnum("status", ["success", "skipped", "failed"]).notNull(),
    detail: text("detail"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("automation_runs_rule_lead_idx").on(table.ruleId, table.leadId, table.dedupeKey), index("automation_runs_created_idx").on(table.createdAt)],
);

/** Reusable WhatsApp / email / SMS copy with {{placeholders}}. */
export const messageTemplates = mysqlTable(
  "message_templates",
  {
    id: int("id").autoincrement().primaryKey(),
    templateKey: varchar("templateKey", { length: 80 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    channel: mysqlEnum("channel", ["whatsapp", "email", "sms"]).notNull(),
    subject: varchar("subject", { length: 200 }),
    body: text("body").notNull(),
    providerTemplate: varchar("providerTemplate", { length: 120 }),
    providerParams: json("providerParams").$type<string[]>(),
    isActive: boolean("isActive").default(true).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [uniqueIndex("message_templates_key_unique").on(table.templateKey)],
);

/** Outbox for every automated or manual message, including quiet-hour deferrals. */
export const outboundMessages = mysqlTable(
  "outbound_messages",
  {
    id: int("id").autoincrement().primaryKey(),
    leadId: int("leadId").notNull().references(() => leads.id, { onDelete: "cascade" }),
    templateId: int("templateId").references(() => messageTemplates.id, { onDelete: "set null" }),
    channel: mysqlEnum("channel", ["whatsapp", "email", "sms"]).notNull(),
    toAddress: varchar("toAddress", { length: 320 }).notNull(),
    subject: varchar("subject", { length: 200 }),
    body: text("body").notNull(),
    status: mysqlEnum("status", ["queued", "sent", "simulated", "failed", "skipped"]).default("queued").notNull(),
    provider: varchar("provider", { length: 40 }),
    providerMessageId: varchar("providerMessageId", { length: 200 }),
    error: varchar("error", { length: 500 }),
    triggeredBy: varchar("triggeredBy", { length: 120 }),
    scheduledFor: timestamp("scheduledFor").defaultNow().notNull(),
    sentAt: timestamp("sentAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("outbound_messages_status_idx").on(table.status, table.scheduledFor), index("outbound_messages_lead_idx").on(table.leadId)],
);

/** Key/value workspace settings (SLA, working hours, routing defaults). */
export const appSettings = mysqlTable("app_settings", {
  id: int("id").autoincrement().primaryKey(),
  settingKey: varchar("settingKey", { length: 80 }).notNull().unique(),
  value: json("value").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type SalesProfile = typeof salesProfiles.$inferSelect;
export type InsertSalesProfile = typeof salesProfiles.$inferInsert;
export type Locality = typeof localities.$inferSelect;
export type InsertLocality = typeof localities.$inferInsert;
export type LocalityAssignment = typeof localityAssignments.$inferSelect;
export type InsertLocalityAssignment = typeof localityAssignments.$inferInsert;
export type Property = typeof properties.$inferSelect;
export type InsertProperty = typeof properties.$inferInsert;
export type Lead = typeof leads.$inferSelect;
export type InsertLead = typeof leads.$inferInsert;
export type LeadActivity = typeof leadActivities.$inferSelect;
export type InsertLeadActivity = typeof leadActivities.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;
export type SiteVisit = typeof siteVisits.$inferSelect;
export type InsertSiteVisit = typeof siteVisits.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;
export type AuditLog = typeof auditLogs.$inferSelect;
export type InsertAuditLog = typeof auditLogs.$inferInsert;
export type LeadSource = typeof leadSources.$inferSelect;
export type LocalityAlias = typeof localityAliases.$inferSelect;
export type LeadPropertyMatch = typeof leadPropertyMatches.$inferSelect;
export type AutomationRule = typeof automationRules.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;
export type MessageTemplate = typeof messageTemplates.$inferSelect;
export type OutboundMessage = typeof outboundMessages.$inferSelect;
export type AppSetting = typeof appSettings.$inferSelect;

/** Local username/password credentials for Admin and Agent console login. */
export const userCredentials = mysqlTable(
  "user_credentials",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_credentials_user_unique").on(table.userId),
    uniqueIndex("user_credentials_email_unique").on(table.email),
  ],
);

export type UserCredential = typeof userCredentials.$inferSelect;
export type InsertUserCredential = typeof userCredentials.$inferInsert;
