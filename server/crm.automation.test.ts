import { beforeEach, describe, expect, it } from "vitest";
import { addWorkingMinutes, evaluateConditions, guessTimeline, mapInboundPayload, nextWorkingTime, normalizePhone, parseBudget, pickAssignee, resolveLocality } from "./crm/engine";
import { MemoryRepo, setRepo } from "./crm/repo";
import { ensureReferenceData, seedDemo } from "./crm/seed";
import * as svc from "./crm/service";
import { formatINR, formatBudgetRange } from "../shared/crm";

const HOURS = { start: "09:00", end: "20:00" };
const ist = (iso: string) => new Date(`${iso}+05:30`);

describe("engine", () => {
  it("normalises Indian phone numbers", () => {
    expect(normalizePhone("98480 12345")).toBe("+919848012345");
    expect(normalizePhone("+91-98480-12345")).toBe("+919848012345");
    expect(normalizePhone("098480 12345")).toBe("+919848012345");
    expect(normalizePhone("0091 9848012345")).toBe("+919848012345");
  });

  it("parses budgets written the way buyers write them", () => {
    expect(parseBudget("₹1.2 Cr")).toEqual({ min: null, max: 12_000_000 });
    expect(parseBudget("80-95 L")).toEqual({ min: 8_000_000, max: 9_500_000 });
    expect(parseBudget("1 to 1.5 crore")).toEqual({ min: 10_000_000, max: 15_000_000 });
    expect(parseBudget("85,00,000")).toEqual({ min: null, max: 8_500_000 });
    expect(parseBudget("95")).toEqual({ min: null, max: 9_500_000 });
    expect(parseBudget("")).toEqual({ min: null, max: null });
  });

  it("formats INR in lakh/crore", () => {
    expect(formatINR(12_500_000)).toBe("₹1.25 Cr");
    expect(formatINR(9_500_000)).toBe("₹95 L");
    expect(formatINR(45_000)).toBe("₹45,000");
    expect(formatBudgetRange(8_000_000, 9_500_000)).toBe("₹80 L–95 L");
  });

  it("resolves misspelt localities and aliases", () => {
    const locs = [
      { id: 1, name: "Gachibowli", zone: "West" },
      { id: 2, name: "Hitech City", zone: "West" },
      { id: 3, name: "Kokapet", zone: "West" },
    ] as never[];
    const aliases = [{ id: 1, localityId: 2, alias: "cyberabad", normalizedAlias: "cyberabad" }] as never[];
    expect((resolveLocality("gachibowly", locs, aliases) as { id: number }).id).toBe(1);
    expect((resolveLocality("Hi-tech city", locs, aliases) as { id: number }).id).toBe(2);
    expect((resolveLocality("flat near Kokapet ORR", locs, aliases) as { id: number }).id).toBe(3);
    expect((resolveLocality("Cyberabad", locs, aliases) as { id: number }).id).toBe(2);
    expect(resolveLocality("Vizag", locs, aliases)).toBeNull();
  });

  it("respects working hours in IST", () => {
    expect(nextWorkingTime(ist("2026-12-15T22:30:00"), HOURS).toISOString()).toBe(ist("2026-12-16T09:00:00").toISOString());
    expect(nextWorkingTime(ist("2026-12-15T07:00:00"), HOURS).toISOString()).toBe(ist("2026-12-15T09:00:00").toISOString());
    expect(addWorkingMinutes(ist("2026-12-15T19:50:00"), 30, HOURS).toISOString()).toBe(ist("2026-12-16T09:20:00").toISOString());
  });

  it("routes by locality rule, then capacity", () => {
    const profiles = [
      { id: 1, displayName: "A", isActive: true, maxOpenLeads: 2 },
      { id: 2, displayName: "B", isActive: true, maxOpenLeads: 10 },
      { id: 3, displayName: "C", isActive: true, maxOpenLeads: 10 },
    ] as never[];
    const rules = [{ id: 9, localityId: 5, salesProfileId: 1, priority: 1, routingMode: "direct", isActive: true, lastAssignedAt: null }] as never[];
    expect(pickAssignee(5, rules, profiles, new Map())?.profileId).toBe(1);
    // A is full → falls back to least-loaded of the rest.
    expect(pickAssignee(5, rules, profiles, new Map([[1, 2], [2, 4], [3, 1]]))?.profileId).toBe(3);
    // Escalation excludes the current owner.
    expect(pickAssignee(5, rules, profiles, new Map(), 1)?.profileId).not.toBe(1);
  });

  it("maps portal / Facebook payloads", () => {
    const fb = mapInboundPayload({ field_data: [{ name: "full_name", values: ["Asha K"] }, { name: "phone_number", values: ["+919876543210"] }, { name: "preferred_location", values: ["Kondapur"] }] });
    expect(fb).toMatchObject({ name: "Asha K", phone: "+919876543210", locality: "Kondapur" });
    const portal = mapInboundPayload({ "Customer Name": "Ravi", Mobile: "9876543210", Project: "Kondapur Greens", Budget: "90 L" });
    expect(portal).toMatchObject({ name: "Ravi", phone: "9876543210", project: "Kondapur Greens", budget: "90 L" });
    expect(guessTimeline("ready to move asap")).toBe("immediate");
  });

  it("evaluates rule conditions", () => {
    const ctx = { lead: { score: 80, status: "new" }, outcome: "interested" };
    expect(evaluateConditions([{ field: "lead.score", op: "gte", value: 75 }], ctx)).toBe(true);
    expect(evaluateConditions([{ field: "outcome", op: "in", value: ["interested"] }, { field: "lead.status", op: "eq", value: "won" }], ctx)).toBe(false);
  });
});

describe("automation playbook", () => {
  let repo: MemoryRepo;
  beforeEach(async () => {
    repo = new MemoryRepo();
    setRepo(repo);
    svc.clock.now = () => ist("2026-12-15T11:00:00");
    await ensureReferenceData(repo);
    const u = await repo.insert("users", { openId: "admin", name: "Admin", role: "admin" });
    const a = await repo.insert("users", { openId: "agent", name: "Agent" });
    const b = await repo.insert("users", { openId: "agent2", name: "Agent Two" });
    await repo.insert("salesProfiles", { userId: u.id, displayName: "Admin", maxOpenLeads: 5 });
    const pa = await repo.insert("salesProfiles", { userId: a.id, displayName: "Agent", maxOpenLeads: 40, phone: "+91 90000 00001" });
    await repo.insert("salesProfiles", { userId: b.id, displayName: "Agent Two", maxOpenLeads: 40 });
    const gachi = (await repo.all("localities")).find((l) => l.name === "Gachibowli")!;
    await repo.insert("localityAssignments", { localityId: gachi.id, salesProfileId: pa.id, priority: 1, routingMode: "direct" });
    await repo.insert("properties", { projectName: "Test Towers", propertyType: "apartment", localityId: gachi.id, configuration: "3 BHK", minPrice: "9000000", maxPrice: "12000000", availableUnits: 5 });
  });

  it("captures, routes, matches, messages and tasks a new lead instantly", async () => {
    const { lead, duplicate } = await svc.captureInbound(mapInboundPayload({ name: "Asha Rao", mobile: "9876543210", location: "gachibowly", budget: "1.1 Cr", bhk: "3 BHK", timeline: "immediate" }), "99acres");
    expect(duplicate).toBe(false);
    const agent = (await repo.all("salesProfiles")).find((p) => p.displayName === "Agent")!;
    expect(lead.assignedTo).toBe(agent.id);
    expect(lead.assignmentReason).toMatch(/locality routing/);
    expect(lead.score).toBeGreaterThan(50);
    expect(lead.nextAction).toBe("First call — qualify requirement");
    expect((await repo.all("leadPropertyMatches", { leadId: lead.id })).length).toBe(1);
    const msgs = await repo.all("outboundMessages", { leadId: lead.id });
    expect(msgs.map((m) => m.status)).toContain("simulated");
    expect(msgs[0].body).toContain("Test Towers");
    expect(msgs[0].body).toContain("Agent");
    expect((await repo.all("notifications")).some((n) => n.title === "New lead assigned")).toBe(true);
  });

  it("merges repeat enquiries instead of duplicating", async () => {
    await svc.captureInbound({ name: "Asha", phone: "9876543210" }, "Website");
    const second = await svc.captureInbound({ name: "Asha R", phone: "+91 98765 43210", message: "Still interested" }, "MagicBricks");
    expect(second.duplicate).toBe(true);
    expect((await repo.all("leads")).length).toBe(1);
    expect(second.lead.duplicateCount).toBe(1);
    expect((await repo.all("tasks", { leadId: second.lead.id })).some((t) => t.title.startsWith("Repeat enquiry"))).toBe(true);
  });

  it("defers automated messages in quiet hours", async () => {
    svc.clock.now = () => ist("2026-12-15T23:10:00");
    const { lead } = await svc.captureInbound({ name: "Night Owl", phone: "9876500000", locality: "Gachibowli" }, "Website");
    const [msg] = await repo.all("outboundMessages", { leadId: lead.id });
    expect(msg.status).toBe("queued");
    svc.clock.now = () => ist("2026-12-16T09:05:00");
    await svc.runSweep();
    expect((await repo.get("outboundMessages", msg.id))!.status).toBe("simulated");
  });

  it("escalates a missed SLA to the next agent", async () => {
    const { lead } = await svc.captureInbound({ name: "Ignored", phone: "9876511111", locality: "Gachibowli" }, "Website");
    svc.clock.now = () => ist("2026-12-15T11:45:00");
    const summary = await svc.runSweep();
    expect(summary.slaBreaches).toBe(1);
    const after = (await repo.get("leads", lead.id))!;
    expect(after.assignedTo).not.toBe(lead.assignedTo);
    expect(after.assignmentReason).toMatch(/SLA escalation/);
    // Not fired twice for the same deadline.
    expect((await svc.runSweep()).slaBreaches).toBe(0);
  });

  it("logging a call moves New → Contacted and clears the SLA", async () => {
    const { lead } = await svc.captureInbound({ name: "Prompt", phone: "9876522222", locality: "Gachibowli" }, "Website");
    const agent = { userId: 2, profileId: lead.assignedTo, isAdmin: false, name: "Agent" };
    await svc.logActivity(lead.id, { activityType: "call", outcome: "connected" }, agent);
    const after = (await repo.get("leads", lead.id))!;
    expect(after.status).toBe("contacted");
    expect(after.firstContactedAt).toBeTruthy();
    svc.clock.now = () => ist("2026-12-15T12:30:00");
    expect((await svc.runSweep()).slaBreaches).toBe(0);
  });

  it("runs the site-visit lifecycle", async () => {
    const { lead } = await svc.captureInbound({ name: "Visitor", phone: "9876533333", locality: "Gachibowli", budget: "1 Cr" }, "Website");
    const prop = (await repo.all("properties"))[0];
    const visit = await svc.scheduleVisit({ leadId: lead.id, propertyId: prop.id, scheduledAt: ist("2026-12-16T10:30:00") }, svc.SYSTEM_ACTOR);
    expect((await repo.get("leads", lead.id))!.status).toBe("site_visit");
    expect((await repo.all("outboundMessages", { leadId: lead.id })).some((m) => m.body.includes("confirmed"))).toBe(true);
    // Reminder fires once inside the 24h window.
    expect((await svc.runSweep()).visitReminders).toBe(1);
    expect((await svc.runSweep()).visitReminders).toBe(0);
    svc.clock.now = () => ist("2026-12-16T12:00:00");
    await svc.updateVisit(visit.id, { status: "completed", outcome: "interested" }, svc.SYSTEM_ACTOR);
    const after = (await repo.get("leads", lead.id))!;
    expect(after.status).toBe("negotiation");
    expect(after.nextAction).toBe("Share cost sheet & payment plan");
  });

  it("re-engages quiet leads, then nurtures them", async () => {
    const { lead } = await svc.captureInbound({ name: "Quiet", phone: "9876544444", locality: "Gachibowli" }, "Website");
    await svc.logActivity(lead.id, { activityType: "call", outcome: "connected" }, svc.SYSTEM_ACTOR);
    svc.clock.now = () => ist("2026-12-21T11:00:00");
    expect((await svc.runSweep()).quietLeads).toBe(1);
    expect((await repo.get("leads", lead.id))!.tags).toContain("re-engaged");
    svc.clock.now = () => ist("2027-01-06T11:00:00");
    await svc.runSweep();
    expect((await repo.get("leads", lead.id))!.status).toBe("nurture");
  });

  it("every open lead keeps a next action", async () => {
    const { lead } = await svc.captureInbound({ name: "Always next", phone: "9876555555", locality: "Gachibowli" }, "Website");
    for (const t of await repo.all("tasks", { leadId: lead.id, status: "open" })) await svc.completeTask(t.id, svc.SYSTEM_ACTOR);
    const after = (await repo.get("leads", lead.id))!;
    expect(after.nextAction).toBeTruthy();
    expect(after.nextFollowUpAt).toBeTruthy();
  });

  it("inbound WhatsApp STOP opts the buyer out", async () => {
    const { lead } = await svc.captureInbound({ name: "Opt out", phone: "9876566666", locality: "Gachibowli" }, "Website");
    await svc.recordInboundMessage("919876566666", "STOP");
    expect((await repo.get("leads", lead.id))!.consentToContact).toBe(false);
    const res = await svc.queueMessage(lead.id, { templateKey: "reengage_whatsapp", triggeredBy: "test" }, svc.SYSTEM_ACTOR);
    expect(res).toHaveProperty("skipped");
  });

  it("seeds a consistent demo desk", async () => {
    svc.clock.now = () => new Date();
    await seedDemo(repo);
    const leads = await repo.all("leads");
    expect(leads.length).toBeGreaterThan(20);
    const open = leads.filter((l) => ["new", "contacted", "qualified", "site_visit", "negotiation"].includes(l.status));
    expect(open.every((l) => l.assignedTo && l.nextAction)).toBe(true);
    expect(leads.filter((l) => l.status === "won").length).toBeGreaterThanOrEqual(2);
  });
});
