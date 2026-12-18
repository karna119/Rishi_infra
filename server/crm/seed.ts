// Reference data for every install, plus an optional realistic demo desk.
import { normalizeText } from "./engine";
import { DEFAULT_RULES, DEFAULT_SETTINGS, LOCALITIES, SOURCES, TEMPLATES } from "./defaults";
import { hashPassword } from "./password";
import type { Repo } from "./repo";
import * as svc from "./service";

/** Idempotent: inserts any missing localities, sources, templates, rules and settings. */
export async function ensureReferenceData(repo: Repo) {
  const localities = await repo.all("localities");
  const aliases = await repo.all("localityAliases");
  for (const l of LOCALITIES) {
    let loc = localities.find((x) => x.name === l.name);
    if (!loc) loc = await repo.insert("localities", { name: l.name, zone: l.zone });
    for (const alias of l.aliases) {
      const normalizedAlias = normalizeText(alias);
      if (!aliases.some((a) => a.normalizedAlias === normalizedAlias))
        aliases.push(await repo.insert("localityAliases", { localityId: loc.id, alias, normalizedAlias }));
    }
  }
  const sources = await repo.all("leadSources");
  for (const s of SOURCES)
    if (!sources.some((x) => x.name === s.name)) await repo.insert("leadSources", { name: s.name, sourceType: s.sourceType as never });
  const templates = await repo.all("messageTemplates");
  for (const t of TEMPLATES)
    if (!templates.some((x) => x.templateKey === t.templateKey)) await repo.insert("messageTemplates", { ...t, subject: t.subject ?? null });
  const rules = await repo.all("automationRules");
  for (const r of DEFAULT_RULES)
    if (!rules.some((x) => x.ruleKey === r.ruleKey)) await repo.insert("automationRules", { ...r, conditions: r.conditions, actions: r.actions });
  const settings = await repo.all("appSettings");
  for (const [settingKey, value] of Object.entries(DEFAULT_SETTINGS))
    if (settingKey !== "webhookToken" && !settings.some((s) => s.settingKey === settingKey)) await repo.insert("appSettings", { settingKey, value });
}

const DAY = 86_400_000;

/** Builds a lived-in desk by replaying real service calls at past times, so every record is consistent. */
export async function seedDemo(repo: Repo) {
  if ((await repo.all("leads")).length) return;
  const realNow = svc.clock.now;
  const base = realNow();
  const at = (daysAgo: number, hour = 11, minute = 0) => {
    const d = new Date(base.getTime() - daysAgo * DAY);
    d.setUTCHours(hour - 5, minute - 30, 0, 0); // hour is IST
    return d;
  };

  const people = [
    { name: "Yash Sharma", email: "yash@hydrealty.example", role: "admin" as const, phone: "+91 98480 11111", designation: "Sales head", max: 25 },
    { name: "Rahul Mehta", email: "rahul@hydrealty.example", role: "user" as const, phone: "+91 98480 22222", designation: "Senior advisor", max: 40 },
    { name: "Priya Sharma", email: "priya@hydrealty.example", role: "user" as const, phone: "+91 98480 33333", designation: "Senior advisor", max: 40 },
    { name: "Arjun Varma", email: "arjun@hydrealty.example", role: "user" as const, phone: "+91 98480 44444", designation: "Luxury advisor", max: 25 },
    { name: "Sana Khan", email: "sana@hydrealty.example", role: "user" as const, phone: "+91 98480 55555", designation: "Advisor", max: 35 },
  ];
  const profiles: Record<string, number> = {};
  for (const p of people) {
    const u = await repo.insert("users", { openId: `demo-${p.name.split(" ")[0].toLowerCase()}`, name: p.name, email: p.email, role: p.role, loginMethod: "demo" });
    const profile = await repo.insert("salesProfiles", { userId: u.id, displayName: p.name, phone: p.phone, email: p.email, team: "Hyderabad desk", designation: p.designation, maxOpenLeads: p.max });
    profiles[p.name.split(" ")[0]] = profile.id;
  }

  const locs = await repo.all("localities");
  const L = (name: string) => locs.find((l) => l.name === name)!.id;
  const routing: [string, string, number, "round_robin" | "least_loaded" | "direct"][] = [
    ["Gachibowli", "Rahul", 1, "round_robin"], ["Gachibowli", "Priya", 1, "round_robin"],
    ["Kondapur", "Rahul", 1, "least_loaded"], ["Madhapur", "Rahul", 1, "least_loaded"], ["Hitech City", "Priya", 1, "least_loaded"],
    ["Financial District", "Priya", 1, "least_loaded"], ["Kokapet", "Priya", 1, "direct"], ["Kokapet", "Rahul", 2, "direct"],
    ["Narsingi", "Priya", 1, "least_loaded"], ["Tellapur", "Rahul", 1, "least_loaded"],
    ["Banjara Hills", "Arjun", 1, "direct"], ["Jubilee Hills", "Arjun", 1, "direct"],
    ["Secunderabad", "Sana", 1, "direct"], ["Kompally", "Sana", 1, "direct"], ["Uppal", "Sana", 1, "direct"], ["LB Nagar", "Sana", 1, "direct"],
  ];
  for (const [loc, who, priority, mode] of routing)
    await repo.insert("localityAssignments", { localityId: L(loc), salesProfileId: profiles[who], priority, routingMode: mode });

  const Cr = 1e7, Lk = 1e5;
  const props: [string, string, string, "apartment" | "villa" | "plot" | "office", string, number, number, number, number][] = [
    ["The Trilight", "Prestige-style Developers", "Kokapet", "apartment", "4 BHK", 1.55 * Cr, 2.15 * Cr, 120, 8],
    ["My Home Mangala", "My Home Group", "Gachibowli", "apartment", "2 & 3 BHK", 86 * Lk, 1.32 * Cr, 300, 14],
    ["Sattva Lake Ridge", "Sattva Group", "Narsingi", "apartment", "3 BHK", 1.08 * Cr, 1.48 * Cr, 220, 6],
    ["Aurum Skyline", "Aurum Estates", "Financial District", "apartment", "3 & 4 BHK", 1.6 * Cr, 2.8 * Cr, 180, 22],
    ["Kondapur Greens", "Greenline Homes", "Kondapur", "apartment", "2 & 3 BHK", 78 * Lk, 1.25 * Cr, 260, 31],
    ["Lakeview Residency", "Meridian Infra", "Madhapur", "apartment", "2 BHK", 68 * Lk, 92 * Lk, 140, 9],
    ["Cyber Heights", "Meridian Infra", "Hitech City", "apartment", "3 BHK", 1.15 * Cr, 1.6 * Cr, 200, 17],
    ["Tellapur Meadows", "Vasantha Builders", "Tellapur", "villa", "4 BHK villas", 2.4 * Cr, 3.6 * Cr, 90, 12],
    ["Banjara Signature", "Royal Crest", "Banjara Hills", "apartment", "4 BHK", 4.5 * Cr, 7.2 * Cr, 40, 5],
    ["Jubilee Enclave Villas", "Royal Crest", "Jubilee Hills", "villa", "5 BHK villas", 9 * Cr, 14 * Cr, 18, 3],
    ["Kompally Courtyard", "Sri Sai Constructions", "Kompally", "apartment", "2 & 3 BHK", 58 * Lk, 88 * Lk, 320, 44],
    ["Shamshabad Airport Plots", "Deccan Land Co.", "Shamshabad", "plot", "200–400 sq yd plots", 45 * Lk, 1.1 * Cr, 260, 70],
    ["FD One Business Park", "Aurum Estates", "Financial District", "office", "Office floors", 2.2 * Cr, 9 * Cr, 60, 11],
    ["Uppal Metro Homes", "Eastgate Developers", "Uppal", "apartment", "2 BHK", 55 * Lk, 72 * Lk, 280, 36],
  ];
  for (const [projectName, developerName, loc, propertyType, configuration, minP, maxP, total, avail] of props)
    await repo.insert("properties", {
      projectName, developerName, propertyType, configuration, localityId: L(loc),
      minPrice: String(Math.round(minP)), maxPrice: String(Math.round(maxP)), totalUnits: total, availableUnits: avail,
      possessionDate: new Date(base.getTime() + (avail % 5) * 180 * DAY),
      description: `${configuration} in ${loc} by ${developerName}.`,
    });
  const P = async (name: string) => (await repo.all("properties")).find((p) => p.projectName === name)!.id;

  const agent = async (leadId: number) => {
    const l = await repo.get("leads", leadId);
    const pr = l?.assignedTo ? await repo.get("salesProfiles", l.assignedTo) : undefined;
    return { userId: pr?.userId ?? null, profileId: pr?.id ?? null, isAdmin: false, name: pr?.displayName ?? "Agent" };
  };
  const set = (d: Date) => (svc.clock.now = () => d);

  type Story = {
    name: string; phone: string; email?: string; source: string; locality: string; budget: string; config?: string; type?: "apartment" | "villa" | "plot" | "office";
    timeline?: string; notes?: string; created: number; createdHour?: number;
    contacted?: boolean; stage?: "qualified" | "site_visit" | "negotiation" | "won" | "lost" | "nurture";
    visit?: { project: string; inDays: number; hour: number; outcome?: "interested" | "needs_follow_up" | "not_interested" | "negotiation_started" | "no_show" };
    follow?: number; lostReason?: string; reply?: string;
  };
  const stories: Story[] = [
    { name: "Ananya Reddy", phone: "9849012345", email: "ananya.r@example.com", source: "Website", locality: "Kokapet", budget: "1.6-2 Cr", config: "4 BHK", timeline: "ready to move, immediate", created: 6, contacted: true, stage: "site_visit", visit: { project: "The Trilight", inDays: 1, hour: 11 } },
    { name: "Vikram Sharma", phone: "9000123456", source: "99acres", locality: "gachibowly", budget: "95 L", config: "3 BHK", timeline: "1-3 months", notes: "Investment, wants rental yield", created: 9, contacted: true, stage: "negotiation", visit: { project: "My Home Mangala", inDays: -3, hour: 16, outcome: "interested" } },
    { name: "Meera Iyer", phone: "9701234567", email: "meera.iyer@example.com", source: "Referral", locality: "Kondapur", budget: "1-1.25 Cr", config: "3 BHK", timeline: "within 30 days", created: 4, contacted: true, stage: "qualified" },
    { name: "Siddharth Rao", phone: "8885012345", source: "Instagram", locality: "Madhapur", budget: "72 L", config: "2 BHK", notes: "First home", created: 0.03, createdHour: 0 },
    { name: "Nikhil Agarwal", phone: "9963012345", email: "nikhil@agarwalventures.example", source: "MagicBricks", locality: "Financial District", budget: "2.4 Cr", type: "office", notes: "Office floor for 60 seats", timeline: "immediate", created: 12, contacted: true, stage: "negotiation", visit: { project: "FD One Business Park", inDays: -5, hour: 12, outcome: "negotiation_started" } },
    { name: "Kavya Nair", phone: "9848098480", email: "kavya.nair@example.com", source: "Google Ads", locality: "Hitech City", budget: "1.2-1.5 Cr", config: "3 BHK", timeline: "1-3 months", created: 2, contacted: true },
    { name: "Rohan Kapoor", phone: "7032012345", source: "Meta Ads", locality: "near Tellapur", budget: "3 Cr", config: "4 BHK villa", type: "villa", created: 3, contacted: true, stage: "site_visit", visit: { project: "Tellapur Meadows", inDays: 2, hour: 10 } },
    { name: "Fatima Siddiqui", phone: "9177012345", source: "Walk-in", locality: "Banjara Hills", budget: "6 Cr", config: "4 BHK", timeline: "immediate", created: 20, contacted: true, stage: "won", visit: { project: "Banjara Signature", inDays: -14, hour: 17, outcome: "interested" } },
    { name: "Harish Goud", phone: "9666012345", source: "Housing.com", locality: "Kompally", budget: "75 L", config: "2 BHK", timeline: "3-6 months", created: 26, contacted: true, stage: "nurture" },
    { name: "Divya Menon", phone: "8008012345", email: "divya.m@example.com", source: "Website", locality: "Narsingi", budget: "1.3 Cr", config: "3 BHK", timeline: "1-3 months", created: 7, contacted: true, stage: "site_visit", visit: { project: "Sattva Lake Ridge", inDays: -1, hour: 11, outcome: "needs_follow_up" } },
    { name: "Arvind Krishnan", phone: "9440012345", source: "99acres", locality: "Gachibowli", budget: "1.1 Cr", config: "3 BHK", created: 8, contacted: true, follow: -2 },
    { name: "Sneha Patil", phone: "7799012345", source: "Meta Ads", locality: "Uppal", budget: "65 L", config: "2 BHK", created: 0.7, createdHour: 10 },
    { name: "Imran Sheikh", phone: "9391012345", source: "Phone call", locality: "Secunderabad", budget: "90 L", config: "3 BHK", timeline: "within 30 days", created: 1, contacted: true, stage: "qualified" },
    { name: "Lakshmi Prasad", phone: "9246012345", source: "Referral", locality: "Jubilee Hills", budget: "12 Cr", config: "5 BHK villa", type: "villa", timeline: "3-6 months", created: 15, contacted: true, stage: "site_visit", visit: { project: "Jubilee Enclave Villas", inDays: -4, hour: 18, outcome: "no_show" } },
    { name: "Aditya Joshi", phone: "8125012345", source: "Google Ads", locality: "Shamshabad", budget: "60 L", type: "plot", notes: "Plot for investment", timeline: "6 months+", created: 11, contacted: true, stage: "lost", lostReason: "Bought elsewhere" },
    { name: "Pooja Verma", phone: "9959012345", email: "pooja.v@example.com", source: "Website", locality: "Kondapur", budget: "85 L - 1 Cr", config: "2 BHK", created: 13, contacted: true, follow: -6 },
    { name: "Karthik Subramanian", phone: "9550012345", source: "MagicBricks", locality: "Hitech City", budget: "1.4 Cr", config: "3 BHK", created: 5, contacted: true, stage: "qualified", reply: "Can we see Cyber Heights on Saturday?" },
    { name: "Neha Gupta", phone: "9030012345", source: "Instagram", locality: "Kokapet", budget: "2.5 Cr", config: "4 BHK", timeline: "immediate", created: 0.15, createdHour: 13 },
    { name: "Ramesh Babu", phone: "9848112233", source: "WhatsApp", locality: "LB Nagar", budget: "55 L", config: "2 BHK", created: 18, contacted: true, stage: "nurture" },
    { name: "Swathi Rao", phone: "9989012345", source: "Housing.com", locality: "Miyapur", budget: "70 L", config: "2 BHK", created: 3, contacted: true },
    { name: "Manoj Tiwari", phone: "7330012345", source: "Website", locality: "Financial District", budget: "1.8-2.2 Cr", config: "3 BHK", timeline: "1-3 months", created: 10, contacted: true, stage: "won", visit: { project: "Aurum Skyline", inDays: -6, hour: 12, outcome: "interested" } },
    { name: "Deepika Rao", phone: "8977012345", email: "deepika@example.com", source: "Referral", locality: "Gachibowli", budget: "1.2 Cr", config: "3 BHK", timeline: "within 30 days", created: 1.5, contacted: true, stage: "site_visit", visit: { project: "My Home Mangala", inDays: 0.4, hour: 17 } },
  ];

  for (const s of stories) {
    const createdAt = at(s.created, s.createdHour ?? 11, 15);
    if (s.createdHour === 0) createdAt.setTime(base.getTime() - s.created * DAY);
    if (+createdAt > +base - 20 * 60_000) createdAt.setTime(base.getTime() - Math.max(s.created * DAY, 25 * 60_000));
    set(createdAt);
    const { lead } = await svc.createLead(
      { fullName: s.name, phone: s.phone, email: s.email, source: s.source, localityText: s.locality, budgetText: s.budget, configuration: s.config, propertyType: s.type, notes: s.notes, purchaseTimeline: undefined },
      svc.SYSTEM_ACTOR,
    );
    if (s.timeline) await repo.update("leads", lead.id, { purchaseTimeline: (await import("./engine")).guessTimeline(s.timeline) });
    if (!s.contacted) continue;
    set(new Date(createdAt.getTime() + 18 * 60_000));
    const a = await agent(lead.id);
    await svc.logActivity(lead.id, { activityType: "call", outcome: "connected", subject: "Intro call — requirement captured", body: `Looking at ${s.config ?? s.type ?? "options"} around ${s.budget}.` }, a);
    if (s.stage && s.stage !== "nurture" && s.stage !== "lost") {
      set(new Date(createdAt.getTime() + 0.8 * DAY));
      await svc.changeStatus(lead.id, "qualified", a, "Budget and timeline confirmed");
    }
    if (s.visit) {
      set(new Date(createdAt.getTime() + 1 * DAY));
      const when = new Date(base.getTime() + s.visit.inDays * DAY);
      when.setUTCHours(s.visit.hour - 5, 30, 0, 0);
      const visit = await svc.scheduleVisit({ leadId: lead.id, propertyId: await P(s.visit.project), scheduledAt: when }, a);
      if (s.visit.outcome) {
        set(new Date(when.getTime() + 90 * 60_000));
        if (s.visit.outcome === "no_show") await svc.updateVisit(visit.id, { status: "no_show" }, a);
        else await svc.updateVisit(visit.id, { status: "completed", outcome: s.visit.outcome, feedback: s.visit.outcome === "interested" ? "Liked the layout and clubhouse; wants best price." : "Discussing with family." }, a);
      }
    }
    if (s.stage === "won") {
      set(new Date(base.getTime() - Math.max(1, s.created / 3) * DAY));
      await svc.changeStatus(lead.id, "negotiation", a, "Price discussion");
      await svc.changeStatus(lead.id, "won", a, "Booking amount received");
    }
    if (s.stage === "lost") {
      set(new Date(createdAt.getTime() + 4 * DAY));
      await svc.changeStatus(lead.id, "lost", a, s.lostReason);
    }
    if (s.stage === "nurture") {
      set(new Date(createdAt.getTime() + 3 * DAY));
      await svc.changeStatus(lead.id, "nurture", a, "Buying in 6 months");
    }
    if (s.reply) {
      set(new Date(base.getTime() - 2 * 3600_000));
      await svc.recordInboundMessage(s.phone, s.reply);
    }
    if (s.follow !== undefined) {
      // Leave the follow-up open and overdue so the sweep has something to escalate.
      const t = (await repo.all("tasks", { leadId: lead.id, status: "open" }))[0];
      if (t) await repo.update("tasks", t.id, { dueAt: new Date(base.getTime() + s.follow * DAY) });
      await repo.update("leads", lead.id, { lastActivityAt: new Date(base.getTime() + s.follow * DAY - DAY) });
      await svc.refreshNextAction(lead.id);
    }
  }
  svc.clock.now = realNow;
  // Replayed history leaves many follow-ups in the past; spread most into today/tomorrow so
  // the desk looks like a working day, keeping the deliberately overdue ones.
  const keepOverdue = new Set(stories.filter((s) => s.follow !== undefined).map((s) => s.name));
  const leadsByName = new Map((await repo.all("leads")).map((l) => [l.id, l.fullName]));
  let i = 0;
  for (const t of (await repo.all("tasks", { status: "open" })).sort((a, b) => a.id - b.id)) {
    if (+t.dueAt >= +base || (t.leadId && keepOverdue.has(leadsByName.get(t.leadId)!))) continue;
    const offsetH = [1.5, 3, 5, 20, 26, 7, 2, 30][i++ % 8];
    await repo.update("tasks", t.id, { dueAt: new Date(base.getTime() + offsetH * 3600_000) });
  }
  for (const l of await repo.all("leads")) await svc.refreshNextAction(l.id);
  await svc.dispatchDueMessages();
  for (const l of await repo.all("leads")) await svc.rescore(l.id);
  await ensureDemoCredentials(repo);
}

/** Ensures seeded demo users have default local credentials for Admin and Agent consoles. */
export async function ensureDemoCredentials(repo: Repo) {
  const users = await repo.all("users");
  const creds = await repo.all("userCredentials");
  const byUser = new Set(creds.map((c) => c.userId));
  for (const u of users) {
    if (u.loginMethod !== "demo" || !u.email || byUser.has(u.id)) continue;
    const defaultPassword = u.role === "admin" ? "Admin@123" : "Agent@123";
    await repo.insert("userCredentials", {
      userId: u.id,
      email: u.email.toLowerCase(),
      passwordHash: hashPassword(defaultPassword),
    });
  }
}
