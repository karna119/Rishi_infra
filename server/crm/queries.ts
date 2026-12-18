// Read models for the UI: lists, dashboards and reports.
import { OPEN_STATUSES, LEAD_STATUSES, type LeadStatus } from "@shared/crm";
import { getRepo, type Row } from "./repo";
import { clock, type Actor } from "./service";

type Lead = Row<"leads">;

async function refs() {
  const repo = await getRepo();
  const [profiles, localities, sources, properties] = await Promise.all([repo.all("salesProfiles"), repo.all("localities"), repo.all("leadSources"), repo.all("properties")]);
  return {
    repo,
    profiles,
    localities,
    sources,
    properties,
    profileById: new Map(profiles.map((p) => [p.id, p])),
    localityById: new Map(localities.map((l) => [l.id, l])),
    sourceById: new Map(sources.map((s) => [s.id, s])),
    propertyById: new Map(properties.map((p) => [p.id, p])),
  };
}

export function visibleTo(actor: Actor, lead: Lead) {
  return actor.isAdmin || lead.assignedTo === actor.profileId || (!lead.assignedTo && !!actor.profileId);
}

function decorate(lead: Lead, r: Awaited<ReturnType<typeof refs>>, now: Date) {
  const owner = lead.assignedTo ? r.profileById.get(lead.assignedTo) : undefined;
  return {
    ...lead,
    ownerName: owner?.displayName ?? null,
    localityName: lead.localityId ? r.localityById.get(lead.localityId)?.name ?? null : lead.preferredLocalityText,
    sourceName: lead.sourceId ? r.sourceById.get(lead.sourceId)?.name ?? null : null,
    isOverdue: !!lead.nextFollowUpAt && +lead.nextFollowUpAt < +now && OPEN_STATUSES.includes(lead.status as LeadStatus),
    slaAtRisk: lead.status === "new" && !lead.firstContactedAt && !!lead.firstResponseDueAt,
  };
}
export type LeadView = ReturnType<typeof decorate>;

/** Priority: overdue first, then hot, then next follow-up soonest, then score. */
function priorityKey(l: LeadView, now: Date) {
  const closed = !OPEN_STATUSES.includes(l.status as LeadStatus);
  return [closed ? 1 : 0, l.isOverdue ? 0 : 1, l.temperature === "hot" ? 0 : l.temperature === "warm" ? 1 : 2, l.nextFollowUpAt ? +l.nextFollowUpAt - +now : 9e15, -l.score];
}

export type LeadFilters = {
  search?: string;
  status?: string;
  localityId?: number;
  assignedTo?: number;
  sourceId?: number;
  temperature?: string;
  view?: "priority" | "all" | "overdue" | "unassigned" | "mine" | "new" | "hot";
  sort?: "priority" | "newest" | "score" | "budget";
  limit?: number;
};

export async function listLeads(actor: Actor, f: LeadFilters = {}) {
  const r = await refs();
  const now = clock.now();
  const q = f.search?.toLowerCase().trim();
  let rows = (await r.repo.all("leads")).filter((l) => visibleTo(actor, l)).map((l) => decorate(l, r, now));
  rows = rows.filter((l) => {
    if (f.status && l.status !== f.status) return false;
    if (f.localityId && l.localityId !== f.localityId) return false;
    if (f.assignedTo && l.assignedTo !== f.assignedTo) return false;
    if (f.sourceId && l.sourceId !== f.sourceId) return false;
    if (f.temperature && l.temperature !== f.temperature) return false;
    if (f.view === "overdue" && !l.isOverdue) return false;
    if (f.view === "unassigned" && l.assignedTo) return false;
    if (f.view === "mine" && l.assignedTo !== actor.profileId) return false;
    if (f.view === "new" && l.status !== "new") return false;
    if (f.view === "hot" && (l.temperature !== "hot" || !OPEN_STATUSES.includes(l.status as LeadStatus))) return false;
    if (f.view === "priority" && !OPEN_STATUSES.includes(l.status as LeadStatus)) return false;
    if (q && !`${l.fullName} ${l.phone} ${l.email ?? ""} ${l.localityName ?? ""} ${l.sourceName ?? ""} ${l.publicId} ${l.configuration ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sort = f.sort ?? "priority";
  rows.sort((a, b) => {
    if (sort === "newest") return +b.createdAt - +a.createdAt;
    if (sort === "score") return b.score - a.score;
    if (sort === "budget") return Number(b.maxBudget ?? 0) - Number(a.maxBudget ?? 0);
    const ka = priorityKey(a, now), kb = priorityKey(b, now);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
  return { total: rows.length, rows: f.limit ? rows.slice(0, f.limit) : rows };
}

export async function leadDetail(actor: Actor, id: number) {
  const r = await refs();
  const lead = await r.repo.get("leads", id);
  if (!lead || !visibleTo(actor, lead)) return null;
  const now = clock.now();
  const [activities, tasks, visits, matches, messages, runs, rules] = await Promise.all([
    r.repo.all("leadActivities", { leadId: id }),
    r.repo.all("tasks", { leadId: id }),
    r.repo.all("siteVisits", { leadId: id }),
    r.repo.all("leadPropertyMatches", { leadId: id }),
    r.repo.all("outboundMessages", { leadId: id }),
    r.repo.all("automationRuns", { leadId: id }),
    r.repo.all("automationRules"),
  ]);
  const ruleById = new Map(rules.map((x) => [x.id, x]));
  return {
    lead: decorate(lead, r, now),
    activities: activities.sort((a, b) => +b.activityAt - +a.activityAt || b.id - a.id).map((a) => ({ ...a, by: a.performedBy ? r.profileById.get(a.performedBy)?.displayName ?? null : null })),
    tasks: tasks.sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1) || +a.dueAt - +b.dueAt).map((t) => ({ ...t, ownerName: r.profileById.get(t.assignedTo)?.displayName ?? null })),
    visits: visits.sort((a, b) => +b.scheduledAt - +a.scheduledAt).map((v) => ({ ...v, projectName: r.propertyById.get(v.propertyId)?.projectName ?? "—" })),
    matches: matches
      .sort((a, b) => b.matchScore - a.matchScore)
      .map((m) => {
        const p = r.propertyById.get(m.propertyId);
        return { ...m, projectName: p?.projectName ?? "—", configuration: p?.configuration ?? null, minPrice: p?.minPrice ?? null, maxPrice: p?.maxPrice ?? null, localityName: p ? r.localityById.get(p.localityId)?.name ?? null : null, availableUnits: p?.availableUnits ?? null };
      }),
    messages: messages.sort((a, b) => +b.createdAt - +a.createdAt),
    automation: runs.sort((a, b) => +b.createdAt - +a.createdAt).map((x) => ({ ...x, ruleName: x.ruleId ? ruleById.get(x.ruleId)?.name ?? "Rule" : x.trigger })),
  };
}

export async function dashboard(actor: Actor) {
  const r = await refs();
  const now = clock.now();
  const leads = (await r.repo.all("leads")).filter((l) => visibleTo(actor, l)).map((l) => decorate(l, r, now));
  const open = leads.filter((l) => OPEN_STATUSES.includes(l.status as LeadStatus));
  const weekAgo = +now - 7 * 86_400_000;
  const monthStart = new Date(now); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const won = leads.filter((l) => l.status === "won");
  const wonMonth = won.filter((l) => l.closedAt && +l.closedAt >= +monthStart);
  const hot = open.filter((l) => l.temperature === "hot");
  const tasks = (await r.repo.all("tasks", { status: "open" })).filter((t) => actor.isAdmin || t.assignedTo === actor.profileId);
  const endOfToday = new Date(now); endOfToday.setUTCHours(18, 29, 59, 999); if (+endOfToday < +now) endOfToday.setTime(+endOfToday + 86_400_000);
  const visits = (await r.repo.all("siteVisits")).filter((v) => actor.isAdmin || v.assignedTo === actor.profileId);
  const upcoming = visits.filter((v) => ["scheduled", "confirmed", "rescheduled"].includes(v.status) && +v.scheduledAt > +now - 3600_000).sort((a, b) => +a.scheduledAt - +b.scheduledAt);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const runs = (await r.repo.all("automationRuns")).filter((x) => x.status === "success");
  const rules = new Map((await r.repo.all("automationRules")).map((x) => [x.id, x]));
  const messages = await r.repo.all("outboundMessages");
  const firstResponses = leads.filter((l) => l.firstContactedAt).map((l) => (+l.firstContactedAt! - +l.createdAt) / 60_000);
  const localityCounts = new Map<string, number>();
  for (const l of open) if (l.localityName) localityCounts.set(l.localityName, (localityCounts.get(l.localityName) ?? 0) + 1);

  return {
    kpis: {
      activeLeads: open.length,
      newThisWeek: leads.filter((l) => +l.createdAt >= weekAgo).length,
      hotLeads: hot.length,
      hotPipelineValue: hot.reduce((s, l) => s + Number(l.estimatedValue ?? l.maxBudget ?? 0), 0),
      pipelineValue: open.reduce((s, l) => s + Number(l.estimatedValue ?? l.maxBudget ?? 0), 0),
      upcomingVisits: upcoming.length,
      nextVisitAt: upcoming[0]?.scheduledAt ?? null,
      wonThisMonthValue: wonMonth.reduce((s, l) => s + Number(l.estimatedValue ?? l.maxBudget ?? 0), 0),
      wonThisMonthCount: wonMonth.length,
      overdueFollowUps: tasks.filter((t) => +t.dueAt < +now).length,
      dueToday: tasks.filter((t) => +t.dueAt >= +now && +t.dueAt <= +endOfToday).length,
      medianFirstResponseMin: firstResponses.length ? Math.round(firstResponses.sort((a, b) => a - b)[Math.floor(firstResponses.length / 2)]) : null,
      automationsLast7d: runs.filter((x) => +x.createdAt >= weekAgo).length,
      messagesLast7d: messages.filter((m) => +m.createdAt >= weekAgo && m.status !== "skipped").length,
      unassigned: open.filter((l) => !l.assignedTo).length,
    },
    pipeline: LEAD_STATUSES.map((s) => ({ status: s, count: leads.filter((l) => l.status === s).length, value: leads.filter((l) => l.status === s).reduce((t, l) => t + Number(l.estimatedValue ?? 0), 0) })),
    priorityLeads: open
      .sort((a, b) => {
        const ka = priorityKey(a, now), kb = priorityKey(b, now);
        for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
        return 0;
      })
      .slice(0, 8),
    upcomingVisits: upcoming.slice(0, 5).map((v) => ({ ...v, leadName: leadById.get(v.leadId)?.fullName ?? "—", projectName: r.propertyById.get(v.propertyId)?.projectName ?? "—", ownerName: r.profileById.get(v.assignedTo)?.displayName ?? null })),
    automationFeed: runs
      .filter((x) => !x.leadId || leadById.has(x.leadId))
      .sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id)
      .slice(0, 8)
      .map((x) => ({ id: x.id, createdAt: x.createdAt, ruleName: x.ruleId ? rules.get(x.ruleId)?.name ?? "Rule" : "Daily digest", leadName: x.leadId ? leadById.get(x.leadId)?.fullName ?? null : null, leadId: x.leadId, detail: x.detail })),
    localities: Array.from(localityCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count })),
  };
}

export async function listTasks(actor: Actor, f: { scope?: "mine" | "team"; status?: "open" | "completed"; assignedTo?: number }) {
  const r = await refs();
  const now = clock.now();
  const leads = new Map((await r.repo.all("leads")).map((l) => [l.id, l]));
  const tasks = (await r.repo.all("tasks", { status: f.status ?? "open" }))
    .filter((t) => (f.scope === "team" && actor.isAdmin ? true : t.assignedTo === actor.profileId))
    .filter((t) => !f.assignedTo || t.assignedTo === f.assignedTo)
    .sort((a, b) => (f.status === "completed" ? +(b.completedAt ?? 0) - +(a.completedAt ?? 0) : +a.dueAt - +b.dueAt))
    .slice(0, 300);
  return tasks.map((t) => {
    const lead = t.leadId ? leads.get(t.leadId) : undefined;
    return { ...t, leadName: lead?.fullName ?? null, leadPhone: lead?.phone ?? null, leadStatus: lead?.status ?? null, leadTemperature: lead?.temperature ?? null, ownerName: r.profileById.get(t.assignedTo)?.displayName ?? null, isOverdue: t.status === "open" && +t.dueAt < +now };
  });
}

export async function listVisits(actor: Actor) {
  const r = await refs();
  const leads = new Map((await r.repo.all("leads")).map((l) => [l.id, l]));
  return (await r.repo.all("siteVisits"))
    .filter((v) => actor.isAdmin || v.assignedTo === actor.profileId)
    .sort((a, b) => +a.scheduledAt - +b.scheduledAt)
    .map((v) => {
      const p = r.propertyById.get(v.propertyId);
      return { ...v, leadName: leads.get(v.leadId)?.fullName ?? "—", leadPhone: leads.get(v.leadId)?.phone ?? null, projectName: p?.projectName ?? "—", localityName: p ? r.localityById.get(p.localityId)?.name ?? null : null, ownerName: r.profileById.get(v.assignedTo)?.displayName ?? null };
    });
}

export async function listProperties() {
  const r = await refs();
  const matches = await r.repo.all("leadPropertyMatches");
  const visits = await r.repo.all("siteVisits");
  return r.properties
    .map((p) => ({ ...p, localityName: r.localityById.get(p.localityId)?.name ?? "—", zone: r.localityById.get(p.localityId)?.zone ?? null, matchedLeads: matches.filter((m) => m.propertyId === p.id).length, visits: visits.filter((v) => v.propertyId === p.id).length }))
    .sort((a, b) => b.matchedLeads - a.matchedLeads || a.projectName.localeCompare(b.projectName));
}

export async function matchingLeadsForProperty(propertyId: number) {
  const r = await refs();
  const now = clock.now();
  const matches = await r.repo.all("leadPropertyMatches", { propertyId });
  const out = [];
  for (const m of matches.sort((a, b) => b.matchScore - a.matchScore)) {
    const l = await r.repo.get("leads", m.leadId);
    if (l) out.push({ ...decorate(l, r, now), matchScore: m.matchScore, matchReason: m.matchReason });
  }
  return out;
}

export async function teamOverview() {
  const r = await refs();
  const now = clock.now();
  const [leads, tasks, rules, users, creds] = await Promise.all([r.repo.all("leads"), r.repo.all("tasks", { status: "open" }), r.repo.all("localityAssignments"), r.repo.all("users"), r.repo.all("userCredentials")]);
  const credUserIds = new Set(creds.map((c) => c.userId));
  return {
    profiles: r.profiles.map((p) => {
      const mine = leads.filter((l) => l.assignedTo === p.id);
      const open = mine.filter((l) => OPEN_STATUSES.includes(l.status as LeadStatus));
      const fr = mine.filter((l) => l.firstContactedAt).map((l) => (+l.firstContactedAt! - +l.createdAt) / 60_000).sort((a, b) => a - b);
      return {
        ...p,
        role: users.find((u) => u.id === p.userId)?.role ?? "user",
        hasCredentials: credUserIds.has(p.userId),
        openLeads: open.length,
        hotLeads: open.filter((l) => l.temperature === "hot").length,
        won: mine.filter((l) => l.status === "won").length,
        overdueTasks: tasks.filter((t) => t.assignedTo === p.id && +t.dueAt < +now).length,
        medianFirstResponseMin: fr.length ? Math.round(fr[Math.floor(fr.length / 2)]) : null,
        localities: rules.filter((x) => x.salesProfileId === p.id && x.isActive).map((x) => r.localityById.get(x.localityId)?.name).filter(Boolean),
      };
    }),
    routing: rules.map((x) => ({ ...x, localityName: r.localityById.get(x.localityId)?.name ?? "—", agentName: r.profileById.get(x.salesProfileId)?.displayName ?? "—" })).sort((a, b) => a.localityName.localeCompare(b.localityName) || a.priority - b.priority),
  };
}

export async function reports(actor: Actor) {
  const r = await refs();
  const leads = (await r.repo.all("leads")).filter((l) => visibleTo(actor, l));
  const visits = await r.repo.all("siteVisits");
  const reached = (l: Lead, s: LeadStatus) => {
    const order: LeadStatus[] = ["new", "contacted", "qualified", "site_visit", "negotiation", "won"];
    if (l.status === "lost" || l.status === "nurture") return s === "new" || (s === "contacted" && !!l.firstContactedAt) || (s === "qualified" && !!l.qualifiedAt);
    return order.indexOf(l.status as LeadStatus) >= order.indexOf(s);
  };
  const funnel = (["new", "contacted", "qualified", "site_visit", "negotiation", "won"] as LeadStatus[]).map((s) => ({ stage: s, count: leads.filter((l) => reached(l, s)).length }));
  const bySource = r.sources
    .map((s) => {
      const mine = leads.filter((l) => l.sourceId === s.id);
      const won = mine.filter((l) => l.status === "won");
      return { source: s.name, leads: mine.length, visits: visits.filter((v) => mine.some((l) => l.id === v.leadId)).length, won: won.length, wonValue: won.reduce((t, l) => t + Number(l.estimatedValue ?? 0), 0), conversion: mine.length ? Math.round((won.length / mine.length) * 1000) / 10 : 0, avgScore: mine.length ? Math.round(mine.reduce((t, l) => t + l.score, 0) / mine.length) : 0 };
    })
    .filter((x) => x.leads)
    .sort((a, b) => b.leads - a.leads);
  const byLocality = r.localities
    .map((loc) => {
      const mine = leads.filter((l) => l.localityId === loc.id);
      return { locality: loc.name, leads: mine.length, open: mine.filter((l) => OPEN_STATUSES.includes(l.status as LeadStatus)).length, won: mine.filter((l) => l.status === "won").length, demand: mine.reduce((t, l) => t + Number(l.maxBudget ?? 0), 0) };
    })
    .filter((x) => x.leads)
    .sort((a, b) => b.leads - a.leads);
  const now = clock.now();
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = +now - i * 7 * 86_400_000;
    const start = end - 7 * 86_400_000;
    const label = new Date(start).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
    return { week: label, leads: leads.filter((l) => +l.createdAt >= start && +l.createdAt < end).length, won: leads.filter((l) => l.closedAt && l.status === "won" && +l.closedAt >= start && +l.closedAt < end).length };
  }).reverse();
  const lostReasons = new Map<string, number>();
  for (const l of leads) if (l.status === "lost") lostReasons.set(l.lostReason ?? "Not specified", (lostReasons.get(l.lostReason ?? "Not specified") ?? 0) + 1);
  const team = (await teamOverview()).profiles.map((p) => ({ name: p.displayName, open: p.openLeads, won: p.won, overdue: p.overdueTasks, firstResponse: p.medianFirstResponseMin }));
  return { funnel, bySource, byLocality, weeks, lostReasons: Array.from(lostReasons.entries()).map(([reason, count]) => ({ reason, count })), team };
}
