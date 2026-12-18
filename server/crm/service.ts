// CRM service layer: every state change goes through here so automations fire consistently.
import crypto from "node:crypto";
import {
  OPEN_STATUSES,
  STATUS_LABEL,
  formatBudgetRange,
  formatINR,
  type LeadStatus,
  type RuleAction,
  type RuleCondition,
  type TaskPriority,
  type TaskType,
  type Trigger,
} from "@shared/crm";
import { DEFAULT_SETTINGS, type Settings } from "./defaults";
import {
  addWorkingMinutes,
  evaluateConditions,
  guessConfiguration,
  guessPropertyType,
  guessTimeline,
  istDateKey,
  istMinutesOfDay,
  isWithinHours,
  matchProperties,
  nextWorkingTime,
  normalizePhone,
  parseBudget,
  pickAssignee,
  renderTemplate,
  resolveLocality,
  scoreLead,
  type InboundLead,
} from "./engine";
import { deliver } from "./messaging";
import { getRepo, repoClock, type Repo, type Row } from "./repo";

export type Lead = Row<"leads">;
export type Actor = { userId: number | null; profileId: number | null; isAdmin: boolean; name: string; system?: boolean };
export const SYSTEM_ACTOR: Actor = { userId: null, profileId: null, isAdmin: true, name: "Automation", system: true };

/** Overridable clock so tests can time-travel. */
export const clock = repoClock;
const minutes = (n: number) => n * 60_000;
/** Marks auto-generated "keep the lead moving" tasks so a specific task can replace them. */
const AUTO_FALLBACK = "auto:fallback";

async function clearFallback(repo: Repo, leadId: number) {
  for (const t of await repo.all("tasks", { leadId, status: "open" }))
    if (t.description === AUTO_FALLBACK) await repo.update("tasks", t.id, { status: "cancelled" });
}

// ---------------------------------------------------------------- settings & refs

export async function getSettings(repo?: Repo): Promise<Settings> {
  const r = repo ?? (await getRepo());
  const rows = await r.all("appSettings");
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) out[row.settingKey] = row.value;
  if (process.env.LEAD_WEBHOOK_TOKEN) out.webhookToken = process.env.LEAD_WEBHOOK_TOKEN;
  return out as Settings;
}

export async function saveSettings(patch: Partial<Settings>) {
  const repo = await getRepo();
  const rows = await repo.all("appSettings");
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const existing = rows.find((r) => r.settingKey === key);
    if (existing) await repo.update("appSettings", existing.id, { value });
    else await repo.insert("appSettings", { settingKey: key, value });
  }
  return getSettings(repo);
}

export async function ensureWebhookToken() {
  const s = await getSettings();
  if (s.webhookToken) return s.webhookToken;
  const token = crypto.randomBytes(18).toString("base64url");
  await saveSettings({ webhookToken: token });
  return token;
}

async function openLoadMap(repo: Repo) {
  const leads = await repo.all("leads");
  const load = new Map<number, number>();
  for (const l of leads) if (l.assignedTo && OPEN_STATUSES.includes(l.status as LeadStatus)) load.set(l.assignedTo, (load.get(l.assignedTo) ?? 0) + 1);
  return load;
}

// ---------------------------------------------------------------- activity & audit

async function addActivity(
  leadId: number,
  activityType: Row<"leadActivities">["activityType"],
  actor: Actor,
  fields: { subject?: string; body?: string; previousStatus?: string; newStatus?: string; metadata?: unknown; touch?: boolean } = {},
) {
  const repo = await getRepo();
  const now = clock.now();
  const row = await repo.insert("leadActivities", {
    leadId,
    activityType,
    performedBy: actor.profileId,
    subject: fields.subject ?? null,
    body: fields.body ?? null,
    previousStatus: fields.previousStatus ?? null,
    newStatus: fields.newStatus ?? null,
    metadata: (fields.metadata ?? (actor.system ? { automated: true } : null)) as never,
    activityAt: now,
  });
  if (fields.touch) await repo.update("leads", leadId, { lastActivityAt: now });
  return row;
}

async function audit(actor: Actor, entityType: string, entityId: number, action: string, beforeData?: unknown, afterData?: unknown) {
  const repo = await getRepo();
  await repo.insert("auditLogs", {
    actorUserId: actor.userId,
    entityType,
    entityId,
    action,
    beforeData: (beforeData ?? null) as never,
    afterData: (afterData ?? null) as never,
  });
}

// ---------------------------------------------------------------- notifications

export async function notifyUsers(userIds: (number | null | undefined)[], n: { kind: string; title: string; message: string; leadId?: number | null }) {
  const repo = await getRepo();
  const unique = Array.from(new Set(userIds.filter((x): x is number => typeof x === "number" && x > 0)));
  for (const userId of unique)
    await repo.insert("notifications", {
      userId,
      leadId: n.leadId ?? null,
      notificationType: n.kind as Row<"notifications">["notificationType"],
      title: n.title.slice(0, 200),
      message: n.message,
    });
}

async function adminUserIds(repo: Repo) {
  return (await repo.all("users")).filter((u) => u.role === "admin").map((u) => u.id);
}

async function ownerUserId(repo: Repo, lead: Lead) {
  if (!lead.assignedTo) return null;
  return (await repo.get("salesProfiles", lead.assignedTo))?.userId ?? null;
}

// ---------------------------------------------------------------- lead creation & dedupe

export type LeadInput = {
  fullName: string;
  phone: string;
  email?: string | null;
  leadType?: Lead["leadType"];
  source?: string | null;
  sourceId?: number | null;
  sourceReference?: string | null;
  localityId?: number | null;
  localityText?: string | null;
  propertyType?: Lead["propertyType"];
  configuration?: string | null;
  minBudget?: number | null;
  maxBudget?: number | null;
  budgetText?: string | null;
  purchaseTimeline?: Lead["purchaseTimeline"];
  notes?: string | null;
  assignedTo?: number | null;
  utmSource?: string | null;
  utmCampaign?: string | null;
  consentToContact?: boolean;
  project?: string | null;
};

async function resolveSource(repo: Repo, sourceId?: number | null, sourceText?: string | null) {
  const sources = await repo.all("leadSources");
  if (sourceId) return sources.find((s) => s.id === sourceId) ?? null;
  const q = String(sourceText ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!q) return sources.find((s) => s.name === "Other") ?? null;
  const hit =
    sources.find((s) => s.name.toLowerCase().replace(/[^a-z0-9]/g, "") === q) ??
    sources.find((s) => q.includes(s.name.toLowerCase().replace(/[^a-z0-9]/g, "")) || s.name.toLowerCase().replace(/[^a-z0-9]/g, "").includes(q)) ??
    (q.includes("facebook") || q.includes("fb") || q.includes("meta") ? sources.find((s) => s.name === "Meta Ads") : undefined) ??
    (q.includes("google") ? sources.find((s) => s.name === "Google Ads") : undefined) ??
    (q.includes("housing") ? sources.find((s) => s.name === "Housing.com") : undefined);
  if (hit) return hit;
  return repo.insert("leadSources", { name: String(sourceText).slice(0, 100), sourceType: "other" });
}

export async function findDuplicate(repo: Repo, normalizedPhone: string, email?: string | null) {
  if (normalizedPhone) {
    const byPhone = await repo.all("leads", { normalizedPhone });
    if (byPhone.length) return byPhone.sort((a, b) => +b.createdAt - +a.createdAt)[0];
  }
  if (email) {
    const lower = email.trim().toLowerCase();
    const all = await repo.all("leads");
    return all.find((l) => l.email?.toLowerCase() === lower);
  }
  return undefined;
}

function publicId() {
  return `HRL-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

/** Creates a lead (or merges a repeat enquiry) and runs the automation playbook. */
export async function createLead(input: LeadInput, actor: Actor): Promise<{ lead: Lead; duplicate: boolean }> {
  const repo = await getRepo();
  const now = clock.now();
  const normalizedPhone = normalizePhone(input.phone);
  if (!normalizedPhone && !input.email) throw new Error("A phone number or email is required");
  const source = await resolveSource(repo, input.sourceId, input.source);

  const existing = await findDuplicate(repo, normalizedPhone, input.email);
  if (existing) {
    const merged: Partial<Lead> = {
      duplicateCount: existing.duplicateCount + 1,
      lastActivityAt: now,
      email: existing.email ?? input.email ?? null,
      notes: [existing.notes, input.notes ? `Re-enquiry (${source?.name ?? "unknown"}): ${input.notes}` : null].filter(Boolean).join("\n") || null,
    };
    await repo.update("leads", existing.id, merged);
    await addActivity(existing.id, "system", actor, {
      subject: `Repeat enquiry via ${source?.name ?? "unknown source"}`,
      body: [input.project && `Project: ${input.project}`, input.localityText && `Locality: ${input.localityText}`, input.budgetText && `Budget: ${input.budgetText}`, input.notes]
        .filter(Boolean)
        .join("\n") || undefined,
    });
    await fire("re_enquiry", existing.id, { source: source?.name ?? "" });
    return { lead: (await repo.get("leads", existing.id))!, duplicate: true };
  }

  const [localities, aliases] = await Promise.all([repo.all("localities"), repo.all("localityAliases")]);
  const locality = input.localityId
    ? localities.find((l) => l.id === input.localityId) ?? null
    : resolveLocality(input.localityText ?? input.project, localities, aliases);
  const budget = input.maxBudget || input.minBudget ? { min: input.minBudget ?? null, max: input.maxBudget ?? null } : parseBudget(input.budgetText);
  const settings = await getSettings(repo);

  const lead = await repo.insert("leads", {
    publicId: publicId(),
    fullName: input.fullName.trim().slice(0, 150) || "Unknown enquiry",
    phone: input.phone || "",
    normalizedPhone,
    email: input.email?.trim() || null,
    leadType: input.leadType ?? "buyer",
    sourceId: source?.id ?? null,
    sourceReference: input.sourceReference ?? null,
    localityId: locality?.id ?? null,
    preferredLocalityText: input.localityText ?? null,
    propertyType: input.propertyType ?? guessPropertyType(`${input.configuration ?? ""} ${input.notes ?? ""} ${input.project ?? ""}`),
    configuration: input.configuration ?? guessConfiguration(input.notes ?? undefined, input.project ?? undefined),
    minBudget: budget.min ? String(budget.min) : null,
    maxBudget: budget.max ? String(budget.max) : null,
    purchaseTimeline: input.purchaseTimeline ?? guessTimeline(input.notes ?? undefined),
    status: "new",
    notes: [input.project ? `Enquired about: ${input.project}` : null, input.notes].filter(Boolean).join("\n") || null,
    utmSource: input.utmSource ?? null,
    utmCampaign: input.utmCampaign ?? null,
    consentToContact: input.consentToContact ?? true,
    consentCapturedAt: now,
    firstResponseDueAt: addWorkingMinutes(now, settings.slaMinutes, settings.workingHours),
    lastActivityAt: now,
    estimatedValue: budget.max ? String(budget.max) : null,
  });
  await addActivity(lead.id, "system", actor, { subject: `Lead captured from ${source?.name ?? "manual entry"}`, body: locality ? `Locality resolved to ${locality.name}` : undefined });
  if (input.assignedTo) await assignLead(lead.id, input.assignedTo, actor, "Assigned at creation");
  await fire("lead_created", lead.id, { source: source?.name ?? "" });
  await refreshNextAction(lead.id);
  return { lead: (await repo.get("leads", lead.id))!, duplicate: false };
}

export async function captureInbound(payload: InboundLead, sourceName: string, extraNotes?: string) {
  if (payload.sourceReference) {
    // Providers retry webhooks; the same lead id must never count as a repeat enquiry.
    const repo = await getRepo();
    const seen = (await repo.all("leads", { sourceReference: payload.sourceReference }))[0];
    if (seen) return { lead: seen, duplicate: true };
  }
  return createLead(
    {
      fullName: payload.name,
      phone: payload.phone,
      email: payload.email,
      source: sourceName,
      sourceReference: payload.sourceReference,
      localityText: payload.locality ?? payload.project,
      budgetText: payload.budget,
      configuration: payload.configuration ?? guessConfiguration(payload.message, payload.project),
      propertyType: guessPropertyType(`${payload.propertyType ?? ""} ${payload.configuration ?? ""}`) ?? undefined,
      purchaseTimeline: guessTimeline(payload.timeline ?? payload.message),
      notes: [extraNotes, payload.message].filter(Boolean).join("\n") || undefined,
      project: payload.project,
      leadType: (["buyer", "investor", "tenant", "commercial"].find((t) => payload.leadType?.toLowerCase().includes(t)) as Lead["leadType"]) ?? undefined,
      utmSource: payload.utmSource,
      utmCampaign: payload.utmCampaign,
    },
    SYSTEM_ACTOR,
  );
}

// ---------------------------------------------------------------- lead updates

export async function updateLead(id: number, patch: Partial<LeadInput> & { notes?: string | null }, actor: Actor) {
  const repo = await getRepo();
  const before = await repo.get("leads", id);
  if (!before) throw new Error("Lead not found");
  const next: Partial<Lead> = {};
  if (patch.fullName !== undefined) next.fullName = patch.fullName;
  if (patch.phone !== undefined) { next.phone = patch.phone; next.normalizedPhone = normalizePhone(patch.phone); }
  if (patch.email !== undefined) next.email = patch.email || null;
  if (patch.leadType !== undefined) next.leadType = patch.leadType;
  if (patch.localityId !== undefined) next.localityId = patch.localityId;
  if (patch.propertyType !== undefined) next.propertyType = patch.propertyType;
  if (patch.configuration !== undefined) next.configuration = patch.configuration;
  if (patch.minBudget !== undefined) next.minBudget = patch.minBudget ? String(patch.minBudget) : null;
  if (patch.maxBudget !== undefined) { next.maxBudget = patch.maxBudget ? String(patch.maxBudget) : null; next.estimatedValue = next.maxBudget; }
  if (patch.purchaseTimeline !== undefined) next.purchaseTimeline = patch.purchaseTimeline;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.sourceId !== undefined) next.sourceId = patch.sourceId;
  if (patch.consentToContact !== undefined) next.consentToContact = patch.consentToContact;
  await repo.update("leads", id, next);
  await audit(actor, "lead", id, "update", before, next);
  if (["localityId", "propertyType", "configuration", "minBudget", "maxBudget"].some((k) => k in next)) await rematch(id);
  await rescore(id);
  return (await repo.get("leads", id))!;
}

export async function assignLead(leadId: number, profileId: number | null, actor: Actor, reason?: string) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) throw new Error("Lead not found");
  let target = profileId;
  let ruleId: number | null = null;
  let why = reason ?? "Manual assignment";
  if (!target) {
    const [rules, profiles, load] = await Promise.all([repo.all("localityAssignments"), repo.all("salesProfiles"), openLoadMap(repo)]);
    const decision = pickAssignee(lead.localityId, rules, profiles, load, reason === "escalation" ? lead.assignedTo : null);
    if (!decision) return lead;
    target = decision.profileId;
    ruleId = decision.ruleId;
    why = reason === "escalation" ? `SLA escalation: ${decision.reason}` : decision.reason;
    if (ruleId) {
      const rule = await repo.get("localityAssignments", ruleId);
      if (rule) await repo.update("localityAssignments", ruleId, { lastAssignedAt: clock.now(), assignedCount: rule.assignedCount + 1 });
    }
  }
  if (target === lead.assignedTo) return lead;
  const profile = await repo.get("salesProfiles", target);
  if (!profile) throw new Error("Sales profile not found");
  await repo.update("leads", leadId, { assignedTo: target, assignmentRuleId: ruleId, assignmentReason: why.slice(0, 255) });
  // Move open tasks with the lead so nothing is orphaned.
  for (const t of await repo.all("tasks", { leadId, status: "open" })) await repo.update("tasks", t.id, { assignedTo: target });
  await addActivity(leadId, "assignment", actor, { subject: `Assigned to ${profile.displayName}`, body: why });
  await audit(actor, "lead", leadId, "assign", { assignedTo: lead.assignedTo }, { assignedTo: target, reason: why });
  if (!actor.system && actor.profileId !== target)
    await notifyUsers([profile.userId], { kind: "lead_assigned", title: "Lead assigned to you", message: `${lead.fullName} — ${why}`, leadId });
  return (await repo.get("leads", leadId))!;
}

export async function changeStatus(leadId: number, status: LeadStatus, actor: Actor, reason?: string, depth = 0, fromRule = false) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) throw new Error("Lead not found");
  if (lead.status === status) return lead;
  const now = clock.now();
  const patch: Partial<Lead> = { status, statusReason: reason ?? null, lastActivityAt: now };
  if (status === "qualified" && !lead.qualifiedAt) patch.qualifiedAt = now;
  if (status === "won" || status === "lost") patch.closedAt = now;
  if (status === "lost") patch.lostReason = reason ?? "Not specified";
  if (status === "nurture") patch.nurtureStep = 0;
  if (lead.status === "new" && status !== "new" && !lead.firstContactedAt) patch.firstContactedAt = now;
  await repo.update("leads", leadId, patch);
  await addActivity(leadId, "stage_change", actor, { subject: `${STATUS_LABEL[lead.status as LeadStatus]} → ${STATUS_LABEL[status]}`, body: reason, previousStatus: lead.status, newStatus: status });
  await audit(actor, "lead", leadId, "status", { status: lead.status }, { status, reason });
  if (status === "won" || status === "lost" || status === "nurture") {
    for (const t of await repo.all("tasks", { leadId, status: "open" })) await repo.update("tasks", t.id, { status: "cancelled" });
  } else if (["qualified", "site_visit", "negotiation"].includes(status)) {
    // Qualification tasks are stale once the buyer has moved on.
    for (const t of await repo.all("tasks", { leadId, status: "open" }))
      if (t.title.startsWith("First call") || t.title.startsWith("Re-engage")) await repo.update("tasks", t.id, { status: "completed", completedAt: now, completedBy: actor.profileId });
  }
  await fire("status_changed", leadId, { fromStatus: lead.status, toStatus: status }, undefined, depth + 1);
  await rescore(leadId);
  // Inside a rule, the rule's own tasks decide the next action; fire() refreshes afterwards.
  if (!fromRule) await refreshNextAction(leadId);
  return (await repo.get("leads", leadId))!;
}

const HUMAN_CONTACT = new Set(["call", "email", "whatsapp", "meeting"]);

export async function logActivity(
  leadId: number,
  input: { activityType: "call" | "email" | "whatsapp" | "meeting" | "note"; subject?: string; body?: string; outcome?: string; nextFollowUpAt?: Date | null; nextActionTitle?: string },
  actor: Actor,
) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) throw new Error("Lead not found");
  const now = clock.now();
  await addActivity(leadId, input.activityType, actor, { subject: input.subject ?? input.outcome, body: input.body, metadata: input.outcome ? { outcome: input.outcome } : undefined, touch: true });
  if (HUMAN_CONTACT.has(input.activityType)) {
    const patch: Partial<Lead> = { contactAttempts: lead.contactAttempts + 1 };
    if (!lead.firstContactedAt && input.outcome !== "no_answer") patch.firstContactedAt = now;
    await repo.update("leads", leadId, patch);
    // Answered first contact automatically moves New → Contacted.
    if (lead.status === "new" && input.outcome !== "no_answer") await changeStatus(leadId, "contacted", actor, "First contact logged");
    // Close the matching open call task.
    const openCall = (await repo.all("tasks", { leadId, status: "open" })).filter((t) => t.taskType === input.activityType || (input.activityType === "call" && t.taskType === "follow_up")).sort((a, b) => +a.dueAt - +b.dueAt)[0];
    if (openCall) await repo.update("tasks", openCall.id, { status: "completed", completedAt: now, completedBy: actor.profileId });
  }
  if (input.nextFollowUpAt) {
    await createTask({ leadId, taskType: "follow_up", title: input.nextActionTitle || "Follow up", dueAt: input.nextFollowUpAt, priority: "medium" }, actor);
  }
  await rescore(leadId);
  await refreshNextAction(leadId);
  return (await repo.get("leads", leadId))!;
}

export async function deleteLead(leadId: number, actor: Actor) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) return;
  for (const t of ["leadActivities", "tasks", "siteVisits", "leadPropertyMatches", "outboundMessages", "notifications", "automationRuns"] as const)
    for (const row of await repo.all(t, { leadId } as never)) await repo.remove(t, (row as { id: number }).id);
  await repo.remove("leads", leadId);
  await audit(actor, "lead", leadId, "delete", lead, null);
}

// ---------------------------------------------------------------- scoring & matching

export async function rematch(leadId: number) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) return [];
  const [properties, localities, existing] = await Promise.all([repo.all("properties"), repo.all("localities"), repo.all("leadPropertyMatches", { leadId })]);
  const matches = matchProperties(lead, properties, localities);
  const keep = new Set(matches.map((m) => m.property.id));
  for (const old of existing) if (!keep.has(old.propertyId) && !old.isShortlisted) await repo.remove("leadPropertyMatches", old.id);
  for (const m of matches) {
    const prior = existing.find((e) => e.propertyId === m.property.id);
    if (prior) await repo.update("leadPropertyMatches", prior.id, { matchScore: m.score, matchReason: m.reason });
    else await repo.insert("leadPropertyMatches", { leadId, propertyId: m.property.id, matchScore: m.score, matchReason: m.reason });
  }
  return matches;
}

export async function rescore(leadId: number) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) return null;
  const [source, matches, visits, activities] = await Promise.all([
    lead.sourceId ? repo.get("leadSources", lead.sourceId) : Promise.resolve(undefined),
    repo.all("leadPropertyMatches", { leadId }),
    repo.all("siteVisits", { leadId }),
    repo.all("leadActivities", { leadId }),
  ]);
  const result = scoreLead({
    lead,
    sourceType: source?.sourceType,
    matchCount: matches.length,
    completedVisits: visits.filter((v) => v.status === "completed").length,
    inboundReplies: activities.filter((a) => a.activityType === "whatsapp" && (a.metadata as { direction?: string } | null)?.direction === "inbound").length,
    now: clock.now(),
  });
  if (result.score !== lead.score || result.temperature !== lead.temperature)
    await repo.update("leads", leadId, { score: result.score, temperature: result.temperature });
  return result;
}

// ---------------------------------------------------------------- tasks & next action

export async function createTask(
  input: { leadId?: number | null; propertyId?: number | null; assignedTo?: number | null; taskType: TaskType; title: string; description?: string | null; dueAt: Date; priority: TaskPriority },
  actor: Actor,
) {
  const repo = await getRepo();
  let assignee = input.assignedTo ?? null;
  if (!assignee && input.leadId) assignee = (await repo.get("leads", input.leadId))?.assignedTo ?? null;
  assignee ??= actor.profileId;
  if (!assignee) assignee = (await repo.all("salesProfiles", { isActive: true }))[0]?.id ?? null;
  if (!assignee) throw new Error("No one to assign this task to");
  if (input.leadId) await clearFallback(repo, input.leadId);
  const task = await repo.insert("tasks", {
    leadId: input.leadId ?? null,
    propertyId: input.propertyId ?? null,
    assignedTo: assignee,
    taskType: input.taskType,
    title: input.title.slice(0, 200),
    description: input.description ?? null,
    dueAt: input.dueAt,
    priority: input.priority,
  });
  if (input.leadId) await refreshNextAction(input.leadId);
  return task;
}

export async function completeTask(taskId: number, actor: Actor, note?: string) {
  const repo = await getRepo();
  const task = await repo.get("tasks", taskId);
  if (!task) throw new Error("Task not found");
  await repo.update("tasks", taskId, { status: "completed", completedAt: clock.now(), completedBy: actor.profileId });
  if (task.leadId) {
    await addActivity(task.leadId, "note", actor, { subject: `Done: ${task.title}`, body: note, touch: true });
    await refreshNextAction(task.leadId);
  }
  return repo.get("tasks", taskId);
}

export async function snoozeTask(taskId: number, dueAt: Date) {
  const repo = await getRepo();
  const task = await repo.update("tasks", taskId, { dueAt });
  if (task.leadId) await refreshNextAction(task.leadId);
  return task;
}

/** Keeps lead.nextAction/nextFollowUpAt in sync with the earliest open task; open leads always get one. */
export async function refreshNextAction(leadId: number) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) return;
  const open = (await repo.all("tasks", { leadId, status: "open" })).sort((a, b) => +a.dueAt - +b.dueAt);
  if (!open.length && (OPEN_STATUSES.includes(lead.status as LeadStatus) || lead.status === "nurture")) {
    if (lead.status === "nurture") {
      await repo.update("leads", leadId, { nextAction: "Nurture drip running", nextActionType: "whatsapp", nextFollowUpAt: null });
      return;
    }
    const settings = await getSettings(repo);
    const due = addWorkingMinutes(clock.now(), lead.status === "negotiation" ? 240 : 1440, settings.workingHours);
    await repo.insert("tasks", {
      leadId,
      assignedTo: lead.assignedTo ?? (await repo.all("salesProfiles", { isActive: true }))[0]?.id ?? 0,
      taskType: "follow_up",
      title: lead.status === "negotiation" ? "Close the deal — follow up on offer" : "Follow up",
      description: AUTO_FALLBACK,
      dueAt: due,
      priority: lead.status === "negotiation" ? "high" : "medium",
    });
    return refreshNextAction(leadId);
  }
  const next = open[0];
  await repo.update("leads", leadId, next ? { nextAction: next.title, nextActionType: next.taskType, nextFollowUpAt: next.dueAt } : { nextAction: null, nextActionType: null, nextFollowUpAt: null });
}

// ---------------------------------------------------------------- site visits

export async function scheduleVisit(input: { leadId: number; propertyId: number; scheduledAt: Date; meetingPoint?: string | null; assignedTo?: number | null }, actor: Actor) {
  const repo = await getRepo();
  const lead = await repo.get("leads", input.leadId);
  if (!lead) throw new Error("Lead not found");
  const property = await repo.get("properties", input.propertyId);
  if (!property) throw new Error("Property not found");
  const assignedTo = input.assignedTo ?? lead.assignedTo ?? actor.profileId;
  if (!assignedTo) throw new Error("Assign the lead before booking a visit");
  const visit = await repo.insert("siteVisits", {
    leadId: input.leadId,
    propertyId: input.propertyId,
    assignedTo,
    scheduledAt: input.scheduledAt,
    meetingPoint: input.meetingPoint || `${property.projectName} sales office`,
  });
  // Close any "book a visit" task and create the visit itself as a task.
  await clearFallback(repo, input.leadId);
  for (const t of await repo.all("tasks", { leadId: input.leadId, status: "open" }))
    if (t.taskType === "site_visit") await repo.update("tasks", t.id, { status: "completed", completedAt: clock.now(), completedBy: actor.profileId });
  await repo.insert("tasks", {
    leadId: input.leadId,
    propertyId: input.propertyId,
    assignedTo,
    taskType: "meeting",
    title: `Site visit — ${property.projectName}`,
    dueAt: input.scheduledAt,
    priority: "high",
  });
  await addActivity(input.leadId, "meeting", actor, { subject: `Site visit booked: ${property.projectName}`, body: input.scheduledAt.toISOString(), touch: true });
  await fire("visit_scheduled", input.leadId, { visitId: visit.id });
  await refreshNextAction(input.leadId);
  return visit;
}

export async function updateVisit(
  visitId: number,
  input: { status?: Row<"siteVisits">["status"]; outcome?: Row<"siteVisits">["outcome"]; feedback?: string | null; scheduledAt?: Date },
  actor: Actor,
) {
  const repo = await getRepo();
  const visit = await repo.get("siteVisits", visitId);
  if (!visit) throw new Error("Visit not found");
  const patch: Partial<Row<"siteVisits">> = {};
  if (input.status) patch.status = input.status;
  if (input.outcome) patch.outcome = input.outcome;
  if (input.feedback !== undefined) patch.feedback = input.feedback;
  if (input.scheduledAt) { patch.scheduledAt = input.scheduledAt; patch.reminderSentAt = null; patch.status = "rescheduled"; }
  if (input.status === "completed") patch.completedAt = clock.now();
  const updated = await repo.update("siteVisits", visitId, patch);
  const property = await repo.get("properties", visit.propertyId);
  const visitTask = (await repo.all("tasks", { leadId: visit.leadId, status: "open" })).find((t) => t.taskType === "meeting" && t.propertyId === visit.propertyId);
  if (visitTask) {
    if (input.scheduledAt) await repo.update("tasks", visitTask.id, { dueAt: input.scheduledAt });
    else if (input.status && ["completed", "cancelled", "no_show"].includes(input.status))
      await repo.update("tasks", visitTask.id, { status: input.status === "completed" ? "completed" : "cancelled", completedAt: clock.now() });
  }
  if (input.status === "completed") {
    await addActivity(visit.leadId, "meeting", actor, { subject: `Visited ${property?.projectName ?? "project"} — ${String(input.outcome ?? "unknown").replace(/_/g, " ")}`, body: input.feedback ?? undefined, touch: true });
    await fire("visit_completed", visit.leadId, { visitId, outcome: input.outcome ?? "unknown" });
  } else if (input.status === "no_show") {
    await addActivity(visit.leadId, "meeting", actor, { subject: `Missed visit: ${property?.projectName ?? "project"}` });
    await fire("visit_no_show", visit.leadId, { visitId });
  } else if (input.scheduledAt) {
    await addActivity(visit.leadId, "meeting", actor, { subject: `Visit rescheduled: ${property?.projectName ?? "project"}`, touch: true });
    await fire("visit_scheduled", visit.leadId, { visitId });
  }
  await rescore(visit.leadId);
  await refreshNextAction(visit.leadId);
  return updated;
}

// ---------------------------------------------------------------- messaging

function fmtIST(date: Date) {
  return date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export async function templateVars(leadId: number, extra: Record<string, unknown> = {}) {
  const repo = await getRepo();
  const lead = (await repo.get("leads", leadId))!;
  const settings = await getSettings(repo);
  const [profile, locality, source, matches, properties] = await Promise.all([
    lead.assignedTo ? repo.get("salesProfiles", lead.assignedTo) : Promise.resolve(undefined),
    lead.localityId ? repo.get("localities", lead.localityId) : Promise.resolve(undefined),
    lead.sourceId ? repo.get("leadSources", lead.sourceId) : Promise.resolve(undefined),
    repo.all("leadPropertyMatches", { leadId }),
    repo.all("properties"),
  ]);
  const propById = new Map(properties.map((p) => [p.id, p]));
  const top = matches.sort((a, b) => b.matchScore - a.matchScore).slice(0, 3).map((m) => propById.get(m.propertyId)).filter(Boolean) as Row<"properties">[];
  let visitVars: Record<string, string> = {};
  if (typeof extra.visitId === "number") {
    const visit = await repo.get("siteVisits", extra.visitId);
    const p = visit ? propById.get(visit.propertyId) : undefined;
    if (visit) visitVars = { projectName: p?.projectName ?? "the project", visitTime: fmtIST(visit.scheduledAt), meetingPoint: visit.meetingPoint ?? "Sales office" };
  }
  const requirement = [lead.configuration, lead.propertyType].filter(Boolean).join(" ") || "your requirement";
  const base = (settings.publicUrl || process.env.PUBLIC_APP_URL || "").replace(/\/$/, "");
  const referralLink = base ? `${base}/enquire?ref=${lead.publicId}` : "";
  return {
    name: lead.fullName,
    firstName: lead.fullName.split(/\s+/)[0],
    phone: lead.phone,
    locality: locality?.name ?? lead.preferredLocalityText ?? "Hyderabad",
    localityPhrase: locality ? ` in ${locality.name}` : "",
    budget: lead.maxBudget ? `budget ${formatBudgetRange(lead.minBudget, lead.maxBudget)}` : "your budget",
    requirement,
    score: lead.score,
    source: source?.name ?? "",
    agentName: profile?.displayName ?? settings.companyName,
    agentPhone: profile?.phone ?? settings.companyPhone,
    companyName: settings.companyName,
    referralLink,
    referralLine: referralLink
      ? `Friends or family looking for a home? Share this link and we'll take great care of them: ${referralLink}`
      : "If friends or family are looking, just share their number — we'll take great care of them.",
    matches: top.length ? top.map((p) => `• ${p.projectName} — ${p.configuration ?? p.propertyType}, ${formatINR(p.minPrice)}–${formatINR(p.maxPrice).replace("₹", "")}`).join("\n") : "• Our team will share hand-picked options shortly",
    ...visitVars,
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)])),
  } as Record<string, string | number>;
}

export async function queueMessage(
  leadId: number,
  opts: { templateKey?: string; channel?: "whatsapp" | "email" | "sms"; body?: string; subject?: string; triggeredBy: string; extra?: Record<string, unknown> },
  actor: Actor,
) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead) throw new Error("Lead not found");
  const template = opts.templateKey ? (await repo.all("messageTemplates", { templateKey: opts.templateKey }))[0] : undefined;
  if (opts.templateKey && (!template || !template.isActive)) return { skipped: `Template ${opts.templateKey} is missing or paused` };
  const channel = template?.channel ?? opts.channel ?? "whatsapp";
  const to = channel === "email" ? lead.email : lead.normalizedPhone;
  if (!to) return { skipped: `No ${channel === "email" ? "email" : "phone"} on file` };
  if (!lead.consentToContact) return { skipped: "Buyer has opted out of messages" };
  const vars = await templateVars(leadId, opts.extra);
  const body = renderTemplate(template?.body ?? opts.body ?? "", vars);
  const subject = template?.subject ? renderTemplate(template.subject, vars) : opts.subject ?? null;
  const settings = await getSettings(repo);
  const now = clock.now();
  const sendAt = actor.system ? nextWorkingTime(now, settings.messagingHours) : now; // automations respect quiet hours
  const msg = await repo.insert("outboundMessages", {
    leadId,
    templateId: template?.id ?? null,
    channel,
    toAddress: to,
    subject,
    body,
    triggeredBy: opts.triggeredBy.slice(0, 120),
    scheduledFor: sendAt,
    status: "queued",
  });
  if (sendAt.getTime() <= now.getTime()) await dispatchMessage(msg.id);
  return { messageId: msg.id, deferredUntil: sendAt.getTime() > now.getTime() ? sendAt : null };
}

async function dispatchMessage(messageId: number) {
  const repo = await getRepo();
  const msg = await repo.get("outboundMessages", messageId);
  if (!msg || msg.status !== "queued") return msg;
  const template = msg.templateId ? await repo.get("messageTemplates", msg.templateId) : undefined;
  let params: string[] | undefined;
  if (template?.providerTemplate && template.providerParams?.length) {
    const vars = await templateVars(msg.leadId);
    params = template.providerParams.map((k) => String(vars[k] ?? ""));
  }
  const result = await deliver({ channel: msg.channel, to: msg.toAddress, subject: msg.subject, body: msg.body, providerTemplate: template?.providerTemplate, providerParams: params });
  const updated = await repo.update("outboundMessages", messageId, {
    status: result.status,
    provider: result.provider,
    providerMessageId: result.providerMessageId ?? null,
    error: result.error ?? null,
    sentAt: result.status === "failed" ? null : clock.now(),
  });
  if (result.status !== "failed")
    await addActivity(msg.leadId, msg.channel === "email" ? "email" : "whatsapp", SYSTEM_ACTOR, {
      subject: `${msg.channel === "email" ? "Email" : msg.channel === "sms" ? "SMS" : "WhatsApp"} sent${result.status === "simulated" ? " (simulated)" : ""}: ${template?.name ?? "message"}`,
      body: msg.body,
      metadata: { direction: "outbound", messageId, automated: msg.triggeredBy?.startsWith("rule:") ?? false },
    });
  return updated;
}

export async function dispatchDueMessages() {
  const repo = await getRepo();
  const now = clock.now().getTime();
  const due = (await repo.all("outboundMessages", { status: "queued" })).filter((m) => +m.scheduledFor <= now);
  for (const m of due) await dispatchMessage(m.id);
  return due.length;
}

export async function recordInboundMessage(
  phone: string,
  text: string,
  providerMessageId?: string,
  opts: { profileName?: string; adHeadline?: string; adSourceUrl?: string } = {},
) {
  const repo = await getRepo();
  const normalized = normalizePhone(phone);
  let lead = (await repo.all("leads", { normalizedPhone: normalized })).sort((a, b) => +b.createdAt - +a.createdAt)[0];
  if (!lead) {
    // Click-to-WhatsApp ads carry a referral block; plain messages are organic WhatsApp enquiries.
    const fromAd = Boolean(opts.adHeadline || opts.adSourceUrl);
    lead = (
      await createLead(
        {
          fullName: opts.profileName?.trim() || `WhatsApp ${normalized.slice(-4)}`,
          phone: normalized,
          source: fromAd ? "Meta Ads" : "WhatsApp",
          utmSource: fromAd ? "click_to_whatsapp" : null,
          utmCampaign: opts.adHeadline ?? null,
          localityText: text,
          budgetText: text.match(/\d+(?:\.\d+)?\s*(?:cr|crore|l|lakh|lakhs|lac)\b/i)?.[0] ?? null,
          notes: text,
        },
        SYSTEM_ACTOR,
      )
    ).lead;
    return { leadId: lead.id, created: true };
  }
  if (/^\s*(stop|unsubscribe)\s*$/i.test(text)) await repo.update("leads", lead.id, { consentToContact: false });
  await addActivity(lead.id, "whatsapp", SYSTEM_ACTOR, { subject: "WhatsApp reply from buyer", body: text, metadata: { direction: "inbound", providerMessageId }, touch: true });
  if (lead.status === "nurture" || lead.status === "lost") await changeStatus(lead.id, "contacted", SYSTEM_ACTOR, "Buyer replied on WhatsApp");
  await fire("inbound_message", lead.id, { messagePreview: text.slice(0, 120) });
  return { leadId: lead.id, created: false };
}

// ---------------------------------------------------------------- automation engine

async function alreadyRan(repo: Repo, ruleId: number, leadId: number, dedupeKey: string) {
  const runs = await repo.all("automationRuns", { ruleId, leadId, dedupeKey });
  return runs.some((r) => r.status === "success");
}

/** Runs every active rule for a trigger against one lead. Returns how many rules fired. */
export async function fire(trigger: Trigger, leadId: number, extra: Record<string, unknown> = {}, dedupeKey?: string, depth = 0): Promise<number> {
  if (depth > 4) return 0; // guards against rule loops (status change → rule → status change …)
  const repo = await getRepo();
  const rules = (await repo.all("automationRules", { trigger, isActive: true })).sort((a, b) => a.sortOrder - b.sortOrder);
  let fired = 0;
  for (const rule of rules) {
    const lead = await repo.get("leads", leadId);
    if (!lead) break;
    if (dedupeKey && (await alreadyRan(repo, rule.id, leadId, dedupeKey))) continue;
    const context = { lead, ...extra };
    if (!evaluateConditions(rule.conditions as RuleCondition[], context)) continue;
    const log: string[] = [];
    let status: "success" | "failed" = "success";
    for (const action of rule.actions as RuleAction[]) {
      try {
        log.push(await runAction(action, leadId, rule, extra, depth));
      } catch (error) {
        status = "failed";
        log.push(`✗ ${action.type}: ${(error as Error).message}`);
      }
    }
    await repo.insert("automationRuns", { ruleId: rule.id, leadId, trigger, dedupeKey: dedupeKey ?? null, status, detail: log.join("\n") });
    await repo.update("automationRules", rule.id, { runCount: rule.runCount + 1, lastRunAt: clock.now() });
    fired++;
  }
  if (fired) await refreshNextAction(leadId);
  return fired;
}

async function runAction(action: RuleAction, leadId: number, rule: Row<"automationRules">, extra: Record<string, unknown>, depth: number): Promise<string> {
  const repo = await getRepo();
  const settings = await getSettings(repo);
  const lead = (await repo.get("leads", leadId))!;
  const vars = async () => templateVars(leadId, extra);
  switch (action.type) {
    case "assign": {
      if (lead.assignedTo) return "Already assigned";
      const updated = await assignLead(leadId, null, SYSTEM_ACTOR);
      return updated.assignmentReason ?? "Assigned";
    }
    case "rescore": {
      const r = await rescore(leadId);
      return `Score ${r?.score} (${r?.temperature})`;
    }
    case "match_properties": {
      const m = await rematch(leadId);
      return `${m.length} inventory match${m.length === 1 ? "" : "es"}`;
    }
    case "send_message": {
      const res = await queueMessage(leadId, { templateKey: action.templateKey, triggeredBy: `rule:${rule.ruleKey}`, extra }, SYSTEM_ACTOR);
      if ("skipped" in res) return `Skipped ${action.templateKey}: ${res.skipped}`;
      return res.deferredUntil ? `${action.templateKey} queued for ${fmtIST(res.deferredUntil)} (quiet hours)` : `Sent ${action.templateKey}`;
    }
    case "create_task": {
      const now = clock.now();
      const due = action.businessHours ? addWorkingMinutes(now, action.dueInMinutes, settings.workingHours) : new Date(now.getTime() + minutes(action.dueInMinutes));
      // Don't stack identical open tasks.
      const dup = (await repo.all("tasks", { leadId, status: "open" })).find((t) => t.title === action.title);
      if (dup) return `Task already open: ${action.title}`;
      await createTask({ leadId, taskType: action.taskType, title: action.title, dueAt: due, priority: action.priority }, SYSTEM_ACTOR);
      return `Task: ${action.title} (due ${fmtIST(due)})`;
    }
    case "notify": {
      const v = await vars();
      const ids = action.target === "owner" ? [await ownerUserId(repo, lead)] : await adminUserIds(repo);
      await notifyUsers(ids, { kind: action.kind ?? "automation", title: renderTemplate(action.title, v), message: renderTemplate(action.message, v), leadId });
      return `Notified ${action.target}`;
    }
    case "set_status": {
      if (lead.status === action.status) return `Already ${action.status}`;
      await changeStatus(leadId, action.status, SYSTEM_ACTOR, action.reason ?? rule.name, depth, true);
      return `Moved to ${STATUS_LABEL[action.status]}`;
    }
    case "set_next_action": {
      const due = addWorkingMinutes(clock.now(), action.dueInMinutes, settings.workingHours);
      await createTask({ leadId, taskType: action.actionType, title: action.text, dueAt: due, priority: "medium" }, SYSTEM_ACTOR);
      return `Next action: ${action.text}`;
    }
    case "escalate": {
      const before = lead.assignedTo ? await repo.get("salesProfiles", lead.assignedTo) : undefined;
      let msg = `${lead.fullName} was not contacted within ${settings.slaMinutes} min${before ? ` by ${before.displayName}` : ""}.`;
      if (action.reassign) {
        const updated = await assignLead(leadId, null, SYSTEM_ACTOR, "escalation");
        if (updated.assignedTo !== lead.assignedTo) {
          const after = await repo.get("salesProfiles", updated.assignedTo!);
          msg += ` Reassigned to ${after?.displayName}.`;
          await notifyUsers([after?.userId], { kind: "sla_breach", title: "Escalated lead — call now", message: `${lead.fullName} needs a first call immediately.`, leadId });
          await repo.update("leads", leadId, { firstResponseDueAt: addWorkingMinutes(clock.now(), settings.slaMinutes, settings.workingHours) });
        }
      }
      await notifyUsers(await adminUserIds(repo), { kind: "sla_breach", title: "First-response SLA missed", message: msg, leadId });
      await addActivity(leadId, "system", SYSTEM_ACTOR, { subject: "SLA escalation", body: msg });
      return msg;
    }
    case "add_tag": {
      const tags = Array.from(new Set([...(lead.tags ?? []), action.tag]));
      await repo.update("leads", leadId, { tags });
      return `Tagged ${action.tag}`;
    }
    case "advance_nurture": {
      await repo.update("leads", leadId, { nurtureStep: lead.nurtureStep + 1, lastActivityAt: clock.now() });
      return `Nurture step ${lead.nurtureStep + 1}`;
    }
  }
}

// ---------------------------------------------------------------- the sweep (runs every few minutes)

export async function runSweep() {
  const repo = await getRepo();
  const now = clock.now();
  const settings = await getSettings(repo);
  const summary = { slaBreaches: 0, overdueTasks: 0, visitReminders: 0, quietLeads: 0, messagesSent: 0, digests: 0, at: now.toISOString() };
  const leads = await repo.all("leads");

  // 1. First-response SLA.
  for (const lead of leads) {
    if (lead.status !== "new" || lead.firstContactedAt || !lead.firstResponseDueAt) continue;
    if (+lead.firstResponseDueAt > +now) continue;
    if (await fire("sla_breached", lead.id, {}, `sla:${+lead.firstResponseDueAt}`)) summary.slaBreaches++;
  }

  // 2. Overdue tasks (dedupe per task + threshold bucket so 1h and 24h rules both fire once).
  for (const task of await repo.all("tasks", { status: "open" })) {
    if (!task.leadId || +task.dueAt > +now) continue;
    const overdueMinutes = Math.floor((+now - +task.dueAt) / 60_000);
    if (overdueMinutes < 60) continue;
    const bucket = overdueMinutes >= 1440 ? "24h" : "1h";
    if (await fire("task_overdue", task.leadId, { overdueMinutes, taskTitle: task.title, taskId: task.id }, `task:${task.id}:${bucket}`)) summary.overdueTasks++;
  }

  // 3. Visit reminders for visits in the next 24h.
  for (const visit of await repo.all("siteVisits")) {
    if (!["scheduled", "confirmed", "rescheduled"].includes(visit.status) || visit.reminderSentAt) continue;
    const ahead = +visit.scheduledAt - +now;
    if (ahead <= 0 || ahead > minutes(24 * 60)) continue;
    await fire("visit_upcoming", visit.leadId, { visitId: visit.id }, `visit:${visit.id}:${+visit.scheduledAt}`);
    await repo.update("siteVisits", visit.id, { reminderSentAt: now });
    summary.visitReminders++;
  }

  // 4. Quiet leads → re-engage / nurture / drip. A booked visit means the lead isn't quiet.
  const upcomingVisitLeads = new Set((await repo.all("siteVisits")).filter((v) => ["scheduled", "confirmed", "rescheduled"].includes(v.status) && +v.scheduledAt > +now).map((v) => v.leadId));
  for (const lead of leads) {
    if (lead.status === "won" || lead.status === "lost") continue;
    const last = lead.lastActivityAt ?? lead.createdAt;
    const idleDays = Math.floor((+now - +last) / 86_400_000);
    if (idleDays < 5) continue;
    const fresh = await repo.get("leads", lead.id);
    if (!fresh || fresh.status === "won" || fresh.status === "lost") continue;
    const freshLast = fresh.lastActivityAt ?? fresh.createdAt;
    const freshIdle = Math.floor((+now - +freshLast) / 86_400_000);
    if (freshIdle < 5) continue;
    const hasUpcomingVisit = upcomingVisitLeads.has(fresh.id);
    if (await fire("no_activity", fresh.id, { idleDays: freshIdle, hasUpcomingVisit }, `quiet:${+freshLast}:${fresh.status}:${fresh.nurtureStep}`)) summary.quietLeads++;
  }

  // 5. Messages deferred by quiet hours.
  summary.messagesSent = await dispatchDueMessages();

  // 6. Morning digest once a day per agent.
  if (istMinutesOfDay(now) >= settings.digestHour * 60 && isWithinHours(now, settings.workingHours)) {
    const key = `digest:${istDateKey(now)}`;
    const already = (await repo.all("automationRuns", { trigger: "digest", dedupeKey: key })).length > 0;
    if (!already) {
      const endOfDay = new Date(+now + minutes(24 * 60));
      const tasks = await repo.all("tasks", { status: "open" });
      const visits = await repo.all("siteVisits");
      for (const p of await repo.all("salesProfiles", { isActive: true })) {
        const mine = tasks.filter((t) => t.assignedTo === p.id);
        const overdue = mine.filter((t) => +t.dueAt < +now).length;
        const today = mine.filter((t) => +t.dueAt >= +now && +t.dueAt < +endOfDay).length;
        const v = visits.filter((x) => x.assignedTo === p.id && ["scheduled", "confirmed", "rescheduled"].includes(x.status) && +x.scheduledAt < +endOfDay && +x.scheduledAt > +now).length;
        const hot = leads.filter((l) => l.assignedTo === p.id && l.temperature === "hot" && OPEN_STATUSES.includes(l.status as LeadStatus)).length;
        await notifyUsers([p.userId], { kind: "digest", title: "Your day at a glance", message: `${today} follow-ups due today, ${overdue} overdue, ${v} site visit${v === 1 ? "" : "s"}, ${hot} hot lead${hot === 1 ? "" : "s"}.` });
        summary.digests++;
      }
      await repo.insert("automationRuns", { trigger: "digest", dedupeKey: key, status: "success", detail: `Digest sent to ${summary.digests} agents` });
    }
  }
  return summary;
}
