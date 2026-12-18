import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { CHANNELS, LEAD_STATUSES, LEAD_TYPES, PROPERTY_TYPES, TASK_PRIORITIES, TASK_TYPES, TIMELINES, VISIT_OUTCOMES, VISIT_STATUSES, type RuleAction, type RuleCondition } from "@shared/crm";
import { publicProcedure, router } from "../_core/trpc";
import type { TrpcContext } from "../_core/context";
import { providerStatus } from "./messaging";
import { authenticateConsoleCredentials, CONSOLE_COOKIE_NAME, consoleCookieOptions, resolveConsoleSession, signConsoleSession } from "./auth";
import { hashPassword } from "./password";
import * as q from "./queries";
import { getRepo } from "./repo";
import * as svc from "./service";

// ---------------------------------------------------------------- actor resolution

export async function resolveActor(ctx: TrpcContext): Promise<svc.Actor> {
  const repo = await getRepo();
  const consoleSession = await resolveConsoleSession(repo, ctx.req as { headers?: Record<string, unknown> });
  if (consoleSession) return consoleSession.actor;
  const user = ctx.user;
  if (user && user.id > 0 && !user.isCron) {
    let profile = (await repo.all("salesProfiles", { userId: user.id }))[0];
    if (!profile && user.email) {
      // An admin may have added this person as an agent already: link that profile on first login.
      const invited = (await repo.all("salesProfiles")).find((p) => p.email?.toLowerCase() === user.email!.toLowerCase());
      const invitedUser = invited ? await repo.get("users", invited.userId) : undefined;
      if (invited && invitedUser?.loginMethod === "invite") profile = await repo.update("salesProfiles", invited.id, { userId: user.id });
    }
    if (!profile) {
      // First signed-in user of an install becomes the admin.
      const admins = (await repo.all("users")).filter((u) => u.role === "admin");
      if (!admins.length && user.role !== "admin") await repo.update("users", user.id, { role: "admin" });
      profile = await repo.insert("salesProfiles", { userId: user.id, displayName: user.name || user.email || "Team member", email: user.email ?? null });
    }
    const fresh = await repo.get("users", user.id);
    return { userId: user.id, profileId: profile.id, isAdmin: (fresh?.role ?? user.role) === "admin", name: profile.displayName };
  }
  if (process.env.CRM_DEMO_AUTH === "true") {
    // Opt-in headless demo mode without login.
    const admin = (await repo.all("users")).find((u) => u.role === "admin");
    const profile = admin ? (await repo.all("salesProfiles", { userId: admin.id }))[0] : undefined;
    if (admin && profile) return { userId: admin.id, profileId: profile.id, isAdmin: true, name: profile.displayName };
  }
  throw new TRPCError({ code: "UNAUTHORIZED", message: "Please login (10001)" });
}

const crm = publicProcedure.use(async ({ ctx, next }) => next({ ctx: { ...ctx, actor: await resolveActor(ctx) } }));
const crmAdmin = crm.use(async ({ ctx, next }) => {
  if (!ctx.actor.isAdmin) throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can change this" });
  return next();
});

async function assertLeadAccess(actor: svc.Actor, leadId: number) {
  const repo = await getRepo();
  const lead = await repo.get("leads", leadId);
  if (!lead || !q.visibleTo(actor, lead)) throw new TRPCError({ code: "NOT_FOUND", message: "Lead not found" });
  return lead;
}

const id = z.number().int().positive();
const money = z.number().nonnegative().nullable().optional();
const leadFields = {
  fullName: z.string().min(1).max(150),
  phone: z.string().max(30),
  email: z.string().email().nullable().optional().or(z.literal("")),
  leadType: z.enum(LEAD_TYPES).optional(),
  sourceId: id.nullable().optional(),
  source: z.string().max(100).nullable().optional(),
  localityId: id.nullable().optional(),
  localityText: z.string().max(150).nullable().optional(),
  propertyType: z.enum(PROPERTY_TYPES).nullable().optional(),
  configuration: z.string().max(100).nullable().optional(),
  minBudget: money,
  maxBudget: money,
  budgetText: z.string().max(60).nullable().optional(),
  purchaseTimeline: z.enum(TIMELINES).optional(),
  notes: z.string().max(4000).nullable().optional(),
  assignedTo: id.nullable().optional(),
  consentToContact: z.boolean().optional(),
};

// Simple in-memory rate limit for the public enquiry form.
const hits = new Map<string, number[]>();
function rateLimit(key: string, max = 8, windowMs = 3600_000) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many enquiries — please call us instead." });
  list.push(now);
  hits.set(key, list);
}

export const crmRouter = router({
  auth: router({
    session: publicProcedure.query(async ({ ctx }) => {
      const repo = await getRepo();
      const consoleSession = await resolveConsoleSession(repo, ctx.req as { headers?: Record<string, unknown> });
      if (consoleSession) {
        return { authenticated: true as const, consoleType: consoleSession.consoleType, actor: consoleSession.actor, demo: repo.kind === "memory" };
      }
      if (ctx.user && ctx.user.id > 0 && !ctx.user.isCron) {
        try {
          const actor = await resolveActor(ctx);
          return { authenticated: true as const, consoleType: actor.isAdmin ? ("admin" as const) : ("agent" as const), actor, demo: repo.kind === "memory" };
        } catch {
          // fall through to unauthenticated
        }
      }
      if (process.env.CRM_DEMO_AUTH === "true") {
        try {
          const actor = await resolveActor(ctx);
          return { authenticated: true as const, consoleType: actor.isAdmin ? ("admin" as const) : ("agent" as const), actor, demo: repo.kind === "memory" };
        } catch {
          // fall through
        }
      }
      return { authenticated: false as const, consoleType: null, actor: null, demo: repo.kind === "memory" };
    }),
    login: publicProcedure
      .input(z.object({ email: z.string().email(), password: z.string().min(1), console: z.enum(["admin", "agent"]) }))
      .mutation(async ({ ctx, input }) => {
        const repo = await getRepo();
        const { actor, consoleType } = await authenticateConsoleCredentials(repo, input.email, input.password, input.console);
        const token = await signConsoleSession(actor.userId!, consoleType);
        const res = ctx.res as { cookie?: (name: string, val: string, opts: Record<string, unknown>) => void } | undefined;
        if (typeof res?.cookie === "function") {
          res.cookie(CONSOLE_COOKIE_NAME, token, consoleCookieOptions(ctx.req as { secure?: boolean; headers?: Record<string, unknown> }));
        }
        return { token, actor, consoleType };
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const res = ctx.res as { clearCookie?: (name: string, opts: Record<string, unknown>) => void } | undefined;
      if (typeof res?.clearCookie === "function") {
        const opts = consoleCookieOptions(ctx.req as { secure?: boolean; headers?: Record<string, unknown> });
        res.clearCookie(CONSOLE_COOKIE_NAME, { ...opts, maxAge: -1 });
      }
      return { ok: true };
    }),
    demoAccounts: publicProcedure.query(async () => {
      const repo = await getRepo();
      if (repo.kind !== "memory" && process.env.CRM_SEED_DEMO !== "true") return [];
      const [users, creds] = await Promise.all([repo.all("users"), repo.all("userCredentials")]);
      const credUsers = new Set(creds.map((c) => c.userId));
      return users
        .filter((u) => u.loginMethod === "demo" && u.email && credUsers.has(u.id))
        .map((u) => ({
          name: u.name ?? u.email!,
          email: u.email!,
          role: u.role,
          password: u.role === "admin" ? "Admin@123" : "Agent@123",
        }));
    }),
  }),

  me: crm.query(async ({ ctx }) => {
    const repo = await getRepo();
    const settings = await svc.getSettings(repo);
    const unread = (await repo.all("notifications", { userId: ctx.actor.userId ?? -1 })).filter((n) => !n.readAt).length;
    return { ...ctx.actor, mode: repo.kind, demo: repo.kind === "memory", companyName: settings.companyName, unread, providers: providerStatus() };
  }),

  lookups: crm.query(async () => {
    const repo = await getRepo();
    const [localities, sources, profiles, properties, templates] = await Promise.all([repo.all("localities"), repo.all("leadSources"), repo.all("salesProfiles"), repo.all("properties"), repo.all("messageTemplates")]);
    return {
      localities: localities.filter((l) => l.isActive).sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ id: l.id, name: l.name, zone: l.zone })),
      sources: sources.filter((s) => s.isActive).map((s) => ({ id: s.id, name: s.name, sourceType: s.sourceType })),
      profiles: profiles.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.displayName })),
      properties: properties.filter((p) => p.status === "active").map((p) => ({ id: p.id, name: p.projectName, localityId: p.localityId })),
      templates: templates.filter((t) => t.isActive).map((t) => ({ key: t.templateKey, name: t.name, channel: t.channel })),
    };
  }),

  dashboard: crm.query(({ ctx }) => q.dashboard(ctx.actor)),

  leads: router({
    list: crm
      .input(z.object({ search: z.string().optional(), status: z.enum(LEAD_STATUSES).optional(), localityId: id.optional(), assignedTo: id.optional(), sourceId: id.optional(), temperature: z.enum(["hot", "warm", "cold"]).optional(), view: z.enum(["priority", "all", "overdue", "unassigned", "mine", "new", "hot"]).optional(), sort: z.enum(["priority", "newest", "score", "budget"]).optional(), limit: z.number().int().positive().max(1000).optional() }).optional())
      .query(({ ctx, input }) => q.listLeads(ctx.actor, input ?? {})),
    get: crm.input(z.object({ id })).query(async ({ ctx, input }) => {
      const d = await q.leadDetail(ctx.actor, input.id);
      if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Lead not found" });
      return d;
    }),
    create: crm.input(z.object(leadFields)).mutation(({ ctx, input }) => svc.createLead({ ...input, email: input.email || null }, ctx.actor)),
    update: crm.input(z.object({ id, ...Object.fromEntries(Object.entries(leadFields).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])) as { [K in keyof typeof leadFields]: z.ZodOptional<(typeof leadFields)[K]> } })).mutation(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.id);
      const { id: leadId, ...patch } = input;
      return svc.updateLead(leadId, { ...patch, email: patch.email === "" ? null : patch.email } as never, ctx.actor);
    }),
    setStatus: crm.input(z.object({ id, status: z.enum(LEAD_STATUSES), reason: z.string().max(255).optional() })).mutation(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.id);
      if (input.status === "lost" && !input.reason) throw new TRPCError({ code: "BAD_REQUEST", message: "Add a reason when marking a lead lost" });
      return svc.changeStatus(input.id, input.status, ctx.actor, input.reason);
    }),
    assign: crm.input(z.object({ id, profileId: id.nullable() })).mutation(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.id);
      if (!ctx.actor.isAdmin && input.profileId !== ctx.actor.profileId) throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can reassign leads" });
      return svc.assignLead(input.id, input.profileId, ctx.actor, input.profileId ? undefined : "Auto-routing requested");
    }),
    bulkAssign: crmAdmin.input(z.object({ ids: z.array(id).max(500), profileId: id.nullable() })).mutation(async ({ ctx, input }) => {
      for (const leadId of input.ids) await svc.assignLead(leadId, input.profileId, ctx.actor, input.profileId ? "Bulk reassignment" : "Auto-routing requested");
      return { updated: input.ids.length };
    }),
    logActivity: crm
      .input(z.object({ id, activityType: z.enum(["call", "email", "whatsapp", "meeting", "note"]), outcome: z.string().max(60).optional(), subject: z.string().max(200).optional(), body: z.string().max(4000).optional(), nextFollowUpAt: z.date().nullable().optional(), nextActionTitle: z.string().max(200).optional() }))
      .mutation(async ({ ctx, input }) => {
        await assertLeadAccess(ctx.actor, input.id);
        const { id: leadId, ...rest } = input;
        return svc.logActivity(leadId, rest, ctx.actor);
      }),
    sendMessage: crm
      .input(z.object({ id, templateKey: z.string().optional(), channel: z.enum(CHANNELS).optional(), body: z.string().max(4000).optional(), subject: z.string().max(200).optional() }))
      .mutation(async ({ ctx, input }) => {
        await assertLeadAccess(ctx.actor, input.id);
        if (!input.templateKey && !input.body) throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a template or write a message" });
        const res = await svc.queueMessage(input.id, { templateKey: input.templateKey, channel: input.channel, body: input.body, subject: input.subject, triggeredBy: `manual:${ctx.actor.name}` }, ctx.actor);
        if ("skipped" in res) throw new TRPCError({ code: "BAD_REQUEST", message: res.skipped });
        return res;
      }),
    previewMessage: crm.input(z.object({ id, templateKey: z.string() })).query(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.id);
      const repo = await getRepo();
      const t = (await repo.all("messageTemplates", { templateKey: input.templateKey }))[0];
      if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Template not found" });
      const { renderTemplate } = await import("./engine");
      return { channel: t.channel, body: renderTemplate(t.body, await svc.templateVars(input.id)) };
    }),
    rematch: crm.input(z.object({ id })).mutation(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.id);
      const m = await svc.rematch(input.id);
      await svc.rescore(input.id);
      return { matches: m.length };
    }),
    shortlist: crm.input(z.object({ matchId: id, value: z.boolean() })).mutation(async ({ ctx, input }) => {
      const repo = await getRepo();
      const m = await repo.get("leadPropertyMatches", input.matchId);
      if (!m) throw new TRPCError({ code: "NOT_FOUND", message: "Match not found" });
      await assertLeadAccess(ctx.actor, m.leadId);
      return repo.update("leadPropertyMatches", input.matchId, { isShortlisted: input.value });
    }),
    import: crm
      .input(z.object({ rows: z.array(z.record(z.string(), z.unknown())).max(2000), source: z.string().max(100).optional() }))
      .mutation(async ({ input }) => {
        const { mapInboundPayload } = await import("./engine");
        let created = 0, merged = 0;
        const errors: string[] = [];
        for (const [i, row] of input.rows.entries()) {
          try {
            const mapped = mapInboundPayload(row);
            if (!mapped.phone && !mapped.email) throw new Error("no phone or email");
            const res = await svc.captureInbound(mapped, String(row.source ?? input.source ?? "CSV import"));
            res.duplicate ? merged++ : created++;
          } catch (e) {
            errors.push(`Row ${i + 2}: ${(e as Error).message}`);
          }
        }
        return { created, merged, errors: errors.slice(0, 20) };
      }),
    delete: crmAdmin.input(z.object({ id })).mutation(async ({ ctx, input }) => {
      await svc.deleteLead(input.id, ctx.actor);
      return { ok: true };
    }),
  }),

  tasks: router({
    list: crm.input(z.object({ scope: z.enum(["mine", "team"]).optional(), status: z.enum(["open", "completed"]).optional(), assignedTo: id.optional() }).optional()).query(({ ctx, input }) => q.listTasks(ctx.actor, input ?? {})),
    create: crm
      .input(z.object({ leadId: id.nullable().optional(), taskType: z.enum(TASK_TYPES), title: z.string().min(1).max(200), description: z.string().max(2000).nullable().optional(), dueAt: z.date(), priority: z.enum(TASK_PRIORITIES), assignedTo: id.nullable().optional() }))
      .mutation(async ({ ctx, input }) => {
        if (input.leadId) await assertLeadAccess(ctx.actor, input.leadId);
        return svc.createTask(input, ctx.actor);
      }),
    complete: crm.input(z.object({ id, note: z.string().max(2000).optional() })).mutation(({ ctx, input }) => svc.completeTask(input.id, ctx.actor, input.note)),
    snooze: crm.input(z.object({ id, dueAt: z.date() })).mutation(({ input }) => svc.snoozeTask(input.id, input.dueAt)),
  }),

  visits: router({
    list: crm.query(({ ctx }) => q.listVisits(ctx.actor)),
    schedule: crm.input(z.object({ leadId: id, propertyId: id, scheduledAt: z.date(), meetingPoint: z.string().max(255).nullable().optional() })).mutation(async ({ ctx, input }) => {
      await assertLeadAccess(ctx.actor, input.leadId);
      return svc.scheduleVisit(input, ctx.actor);
    }),
    update: crm
      .input(z.object({ id, status: z.enum(VISIT_STATUSES).optional(), outcome: z.enum(VISIT_OUTCOMES).optional(), feedback: z.string().max(2000).nullable().optional(), scheduledAt: z.date().optional() }))
      .mutation(({ ctx, input }) => {
        const { id: visitId, ...rest } = input;
        if (rest.status === "completed" && !rest.outcome) throw new TRPCError({ code: "BAD_REQUEST", message: "Pick the visit outcome" });
        return svc.updateVisit(visitId, rest, ctx.actor);
      }),
  }),

  properties: router({
    list: crm.query(() => q.listProperties()),
    matches: crm.input(z.object({ id })).query(({ input }) => q.matchingLeadsForProperty(input.id)),
    upsert: crmAdmin
      .input(z.object({ id: id.optional(), projectName: z.string().min(1).max(200), developerName: z.string().max(150).nullable().optional(), propertyType: z.enum(PROPERTY_TYPES), localityId: id, configuration: z.string().max(100).nullable().optional(), minPrice: z.number().positive(), maxPrice: z.number().positive(), availableUnits: z.number().int().nonnegative().nullable().optional(), totalUnits: z.number().int().nonnegative().nullable().optional(), status: z.enum(["active", "sold_out", "paused", "archived"]).optional(), description: z.string().max(2000).nullable().optional() }))
      .mutation(async ({ input }) => {
        const repo = await getRepo();
        const values = { ...input, minPrice: String(Math.min(input.minPrice, input.maxPrice)), maxPrice: String(Math.max(input.minPrice, input.maxPrice)) };
        const { id: pid, ...rest } = values;
        const saved = pid ? await repo.update("properties", pid, rest as never) : await repo.insert("properties", rest as never);
        // New or changed inventory re-matches every open lead so agents see fresh options.
        for (const l of await repo.all("leads")) if (!["won", "lost"].includes(l.status)) await svc.rematch(l.id);
        return saved;
      }),
  }),

  team: router({
    overview: crm.query(() => q.teamOverview()),
    upsertProfile: crmAdmin
      .input(z.object({ id: id.optional(), displayName: z.string().min(1).max(150), phone: z.string().max(30).nullable().optional(), email: z.string().email().nullable().optional().or(z.literal("")), designation: z.string().max(100).nullable().optional(), maxOpenLeads: z.number().int().min(1).max(500), isActive: z.boolean().optional(), password: z.string().min(6).max(128).optional().or(z.literal("")), role: z.enum(["user", "admin"]).optional() }))
      .mutation(async ({ input }) => {
        const repo = await getRepo();
        const { id: pid, password, role, ...rest } = input;
        const email = rest.email ? rest.email.trim().toLowerCase() : null;
        const values = { ...rest, email };
        if (pid) {
          const existing = await repo.get("salesProfiles", pid);
          if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Agent profile not found" });
          const updated = await repo.update("salesProfiles", pid, values);
          const userPatch: { name?: string; email?: string | null; role?: "user" | "admin" } = { name: rest.displayName, email };
          if (role) userPatch.role = role;
          await repo.update("users", existing.userId, userPatch);
          const existingCred = (await repo.all("userCredentials", { userId: existing.userId }))[0];
          if (password) {
            if (!email) throw new TRPCError({ code: "BAD_REQUEST", message: "Email is required to set login credentials" });
            const conflict = (await repo.all("userCredentials")).find((c) => c.email.toLowerCase() === email && c.userId !== existing.userId);
            if (conflict) throw new TRPCError({ code: "BAD_REQUEST", message: "Email is already used by another account" });
            const passwordHash = hashPassword(password);
            if (existingCred) {
              await repo.update("userCredentials", existingCred.id, { email, passwordHash });
            } else {
              await repo.insert("userCredentials", { userId: existing.userId, email, passwordHash });
            }
          } else if (existingCred && email && existingCred.email !== email) {
            const conflict = (await repo.all("userCredentials")).find((c) => c.email.toLowerCase() === email && c.userId !== existing.userId);
            if (conflict) throw new TRPCError({ code: "BAD_REQUEST", message: "Email is already used by another account" });
            await repo.update("userCredentials", existingCred.id, { email });
          }
          return updated;
        }
        if (password && !email) throw new TRPCError({ code: "BAD_REQUEST", message: "Email is required when setting a password" });
        if (email) {
          const conflict = (await repo.all("userCredentials")).find((c) => c.email.toLowerCase() === email);
          if (conflict) throw new TRPCError({ code: "BAD_REQUEST", message: "An account with this email already exists" });
        }
        const user = await repo.insert("users", {
          openId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: input.displayName,
          email,
          role: role ?? "user",
          loginMethod: password ? "local" : "invite",
        });
        if (password && email) {
          await repo.insert("userCredentials", { userId: user.id, email, passwordHash: hashPassword(password) });
        }
        return repo.insert("salesProfiles", { ...values, userId: user.id, team: "Hyderabad desk" });
      }),
    setRouting: crmAdmin
      .input(z.object({ id: id.optional(), localityId: id, salesProfileId: id, priority: z.number().int().min(1).max(9), routingMode: z.enum(["round_robin", "least_loaded", "direct"]), isActive: z.boolean() }))
      .mutation(async ({ input }) => {
        const repo = await getRepo();
        const { id: rid, ...rest } = input;
        const existing = rid ? await repo.get("localityAssignments", rid) : (await repo.all("localityAssignments", { localityId: input.localityId, salesProfileId: input.salesProfileId }))[0];
        return existing ? repo.update("localityAssignments", existing.id, rest) : repo.insert("localityAssignments", rest);
      }),
    removeRouting: crmAdmin.input(z.object({ id })).mutation(async ({ input }) => {
      await (await getRepo()).remove("localityAssignments", input.id);
      return { ok: true };
    }),
  }),

  automation: router({
    rules: crm.query(async () => {
      const repo = await getRepo();
      return (await repo.all("automationRules")).sort((a, b) => a.trigger.localeCompare(b.trigger) || a.sortOrder - b.sortOrder);
    }),
    toggleRule: crmAdmin.input(z.object({ id, isActive: z.boolean() })).mutation(async ({ input }) => (await getRepo()).update("automationRules", input.id, { isActive: input.isActive })),
    updateRule: crmAdmin
      .input(z.object({ id, name: z.string().min(1).max(150).optional(), conditions: z.array(z.object({ field: z.string(), op: z.enum(["eq", "neq", "in", "nin", "gte", "lte", "exists", "contains"]), value: z.unknown().optional() })).optional(), actions: z.array(z.record(z.string(), z.unknown())).optional() }))
      .mutation(async ({ input }) => {
        const { id: rid, ...patch } = input;
        return (await getRepo()).update("automationRules", rid, patch as { conditions?: RuleCondition[]; actions?: RuleAction[] });
      }),
    runs: crm.input(z.object({ limit: z.number().int().positive().max(500).optional() }).optional()).query(async ({ input }) => {
      const repo = await getRepo();
      const [runs, rules, leads] = await Promise.all([repo.all("automationRuns"), repo.all("automationRules"), repo.all("leads")]);
      const ruleById = new Map(rules.map((r) => [r.id, r]));
      const leadById = new Map(leads.map((l) => [l.id, l]));
      return runs
        .sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id)
        .slice(0, input?.limit ?? 100)
        .map((r) => ({ ...r, ruleName: r.ruleId ? ruleById.get(r.ruleId)?.name ?? "Rule" : "Daily digest", leadName: r.leadId ? leadById.get(r.leadId)?.fullName ?? null : null }));
    }),
    runSweep: crmAdmin.mutation(() => svc.runSweep()),
    templates: crm.query(async () => (await getRepo()).all("messageTemplates")),
    updateTemplate: crmAdmin
      .input(z.object({ id, name: z.string().max(150).optional(), subject: z.string().max(200).nullable().optional(), body: z.string().min(1).max(4000).optional(), isActive: z.boolean().optional(), providerTemplate: z.string().max(120).nullable().optional(), providerParams: z.array(z.string()).nullable().optional() }))
      .mutation(async ({ input }) => {
        const { id: tid, ...patch } = input;
        return (await getRepo()).update("messageTemplates", tid, patch);
      }),
    outbox: crm.input(z.object({ limit: z.number().int().positive().max(500).optional() }).optional()).query(async ({ ctx, input }) => {
      const repo = await getRepo();
      const leads = new Map((await repo.all("leads")).map((l) => [l.id, l]));
      return (await repo.all("outboundMessages"))
        .filter((m) => { const l = leads.get(m.leadId); return l && q.visibleTo(ctx.actor, l); })
        .sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id)
        .slice(0, input?.limit ?? 100)
        .map((m) => ({ ...m, leadName: leads.get(m.leadId)?.fullName ?? "—" }));
    }),
  }),

  reports: crm.query(({ ctx }) => q.reports(ctx.actor)),

  notifications: router({
    list: crm.query(async ({ ctx }) => {
      const repo = await getRepo();
      return (await repo.all("notifications", { userId: ctx.actor.userId ?? -1 })).sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id).slice(0, 60);
    }),
    markRead: crm.input(z.object({ id: id.optional() })).mutation(async ({ ctx, input }) => {
      const repo = await getRepo();
      const mine = await repo.all("notifications", { userId: ctx.actor.userId ?? -1 });
      for (const n of mine) if (!n.readAt && (!input.id || n.id === input.id)) await repo.update("notifications", n.id, { readAt: new Date() });
      return { ok: true };
    }),
  }),

  settings: router({
    get: crm.query(async ({ ctx }) => {
      const s = await svc.getSettings();
      const token = await svc.ensureWebhookToken();
      return { ...s, webhookToken: ctx.actor.isAdmin ? token : "", providers: providerStatus(), whatsappVerifyConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN),
        metaLeads: Boolean(process.env.META_VERIFY_TOKEN && process.env.META_PAGE_ACCESS_TOKEN),
        googleAdsKey: Boolean(process.env.GOOGLE_ADS_WEBHOOK_KEY), sweepIntervalMin: Number(process.env.AUTOMATION_SWEEP_INTERVAL_MS ?? 300000) / 60000 };
    }),
    update: crmAdmin
      .input(z.object({ companyName: z.string().min(1).max(120).optional(), companyPhone: z.string().max(30).optional(), slaMinutes: z.number().int().min(5).max(1440).optional(), workingHours: z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }).optional(), messagingHours: z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }).optional(), digestHour: z.number().int().min(0).max(23).optional(), publicUrl: z.string().url().or(z.literal("")).optional() }))
      .mutation(({ input }) => svc.saveSettings(input)),
    rotateWebhookToken: crmAdmin.mutation(async () => {
      await svc.saveSettings({ webhookToken: "" });
      return { token: await svc.ensureWebhookToken() };
    }),
  }),

  /** Public website enquiry form (no login). */
  public: router({
    options: publicProcedure.query(async () => {
      const repo = await getRepo();
      const s = await svc.getSettings(repo);
      return { companyName: s.companyName, companyPhone: s.companyPhone, localities: (await repo.all("localities")).filter((l) => l.isActive).map((l) => l.name).sort() };
    }),
    enquire: publicProcedure
      .input(z.object({ fullName: z.string().min(2).max(150), phone: z.string().min(8).max(20), email: z.string().email().optional().or(z.literal("")), locality: z.string().max(100).optional(), budget: z.string().max(60).optional(), configuration: z.string().max(60).optional(), timeline: z.string().max(60).optional(), message: z.string().max(1000).optional(), consent: z.literal(true), website: z.string().max(0).optional(), utmSource: z.string().max(120).optional(), utmCampaign: z.string().max(150).optional(), ref: z.string().max(40).optional() }))
      .mutation(async ({ ctx, input }) => {
        rateLimit(String(ctx.req.ip ?? ctx.req.headers["x-forwarded-for"] ?? "anon"));
        const repo = await getRepo();
        // ?ref=<lead id> links come from the "deal won" message: past buyers referring friends.
        const referrer = input.ref ? (await repo.all("leads", { publicId: input.ref }))[0] : undefined;
        const res = await svc.captureInbound(
          { name: input.fullName, phone: input.phone, email: input.email || undefined, locality: input.locality, budget: input.budget, configuration: input.configuration, timeline: input.timeline, message: input.message, utmSource: referrer ? "referral" : input.utmSource, utmCampaign: referrer ? `ref ${referrer.publicId}` : input.utmCampaign },
          referrer ? "Referral" : "Website",
          referrer ? `Referred by ${referrer.fullName} (${referrer.publicId})` : undefined,
        );
        if (referrer?.assignedTo) {
          const owner = await repo.get("salesProfiles", referrer.assignedTo);
          await svc.notifyUsers([owner?.userId], { kind: "lead_assigned", title: "New referral 🎉", message: `${referrer.fullName} referred ${input.fullName}. Thank them!`, leadId: res.lead.id });
        }
        return { ok: true, reference: res.lead.publicId };
      }),
  }),
});
