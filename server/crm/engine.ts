// Pure decision logic: no I/O, so every rule here is unit-tested directly.
import type { RuleCondition, Timeline } from "@shared/crm";
import type { Row } from "./repo";

type Lead = Row<"leads">;
type Property = Row<"properties">;
type Locality = Row<"localities">;
type Alias = Row<"localityAliases">;
type Profile = Row<"salesProfiles">;
type Assignment = Row<"localityAssignments">;

// ---------- Phone, text and money normalisation ----------

/** Normalises Indian numbers to +91XXXXXXXXXX; other numbers keep their digits with a leading +. */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length === 14 && digits.startsWith("0091")) return `+${digits.slice(2)}`;
  return `+${digits}`;
}

export function isValidIndianMobile(phone: string) {
  return /^\+91[6-9]\d{9}$/.test(phone);
}

export function normalizeText(s: string | null | undefined) {
  return String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const UNIT: Record<string, number> = { cr: 1e7, crore: 1e7, crores: 1e7, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, k: 1e3 };

/** "₹1.2 Cr", "80-95 L", "1 to 1.5 crore", "8500000" → rupee range. */
export function parseBudget(raw: unknown): { min: number | null; max: number | null } {
  if (typeof raw === "number" && Number.isFinite(raw)) return { min: null, max: raw };
  const text = String(raw ?? "").toLowerCase().replace(/₹|rs\.?|inr|,/g, " ").trim();
  if (!text) return { min: null, max: null };
  const parts = text.split(/\s*(?:-|–|to)\s*/).filter(Boolean).slice(0, 2);
  const parsed = parts.map((p) => {
    const m = p.match(/(\d+(?:\.\d+)?)\s*([a-z]+)?/);
    if (!m) return null;
    return { n: Number(m[1]), unit: m[2] && UNIT[m[2]] ? UNIT[m[2]] : null };
  });
  if (parsed.some((p) => !p)) return { min: null, max: null };
  const lastUnit = parsed[parsed.length - 1]!.unit;
  const values = parsed.map((p) => {
    const unit = p!.unit ?? lastUnit ?? (p!.n < 100 ? 1e5 : 1); // bare "95" from forms means lakhs
    return Math.round(p!.n * unit);
  });
  if (values.length === 1) return { min: null, max: values[0] };
  return { min: Math.min(...values), max: Math.max(...values) };
}

function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Resolves free text ("gachibowly", "Hi-tech city", "near DLF Gachibowli") to a canonical locality. */
export function resolveLocality(text: string | null | undefined, localities: Locality[], aliases: Alias[]): Locality | null {
  const q = normalizeText(text);
  if (!q) return null;
  const byId = new Map(localities.map((l) => [l.id, l]));
  const names: { key: string; loc: Locality }[] = [
    ...localities.map((l) => ({ key: normalizeText(l.name), loc: l })),
    ...aliases.map((a) => ({ key: a.normalizedAlias, loc: byId.get(a.localityId)! })).filter((x) => x.loc),
  ];
  const exact = names.find((n) => n.key === q);
  if (exact) return exact.loc;
  const contained = names.filter((n) => n.key.length >= 4 && ` ${q} `.includes(` ${n.key} `)).sort((a, b) => b.key.length - a.key.length);
  if (contained.length) return contained[0].loc;
  let best: { d: number; loc: Locality } | null = null;
  for (const n of names) {
    const d = levenshtein(q, n.key);
    const limit = n.key.length >= 8 ? 2 : 1;
    if (d <= limit && (!best || d < best.d)) best = { d, loc: n.loc };
  }
  return best?.loc ?? null;
}

// ---------- Working hours (IST, no DST) ----------

const IST_OFFSET_MIN = 330;
export type WorkingHours = { start: string; end: string };

export function istMinutesOfDay(date: Date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function hm(s: string) {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function isWithinHours(date: Date, hours: WorkingHours) {
  const m = istMinutesOfDay(date);
  return m >= hm(hours.start) && m < hm(hours.end);
}

/** Returns `date` if it falls inside working hours, else the next opening time. */
export function nextWorkingTime(date: Date, hours: WorkingHours): Date {
  const m = istMinutesOfDay(date);
  const start = hm(hours.start);
  const end = hm(hours.end);
  if (m >= start && m < end) return date;
  const addMin = m < start ? start - m : 24 * 60 - m + start;
  const next = new Date(date.getTime() + addMin * 60_000);
  next.setUTCSeconds(0, 0);
  return next;
}

/** Adds minutes of *working* time, rolling over closed hours. */
export function addWorkingMinutes(from: Date, minutes: number, hours: WorkingHours): Date {
  let cursor = nextWorkingTime(from, hours);
  let remaining = minutes;
  const end = hm(hours.end);
  while (remaining > 0) {
    const left = end - istMinutesOfDay(cursor);
    if (remaining <= left) return new Date(cursor.getTime() + remaining * 60_000);
    remaining -= left;
    cursor = nextWorkingTime(new Date(cursor.getTime() + left * 60_000), hours);
  }
  return cursor;
}

export function istDateKey(date: Date) {
  return new Date(date.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

// ---------- Scoring ----------

const SOURCE_POINTS: Record<string, number> = {
  referral: 20, walk_in: 20, website: 14, whatsapp: 14, phone: 14, property_portal: 10, google_ads: 10, meta_ads: 7, import: 5, other: 5,
};
const TIMELINE_POINTS: Record<Timeline, number> = {
  immediate: 25, within_30_days: 22, one_to_three_months: 15, three_to_six_months: 8, six_plus_months: 3, unknown: 5,
};

export type ScoreInput = {
  lead: Lead;
  sourceType?: string | null;
  matchCount: number;
  completedVisits: number;
  inboundReplies: number;
  now?: Date;
};

export function scoreLead({ lead, sourceType, matchCount, completedVisits, inboundReplies, now = new Date() }: ScoreInput) {
  const factors: { label: string; points: number }[] = [];
  const add = (label: string, points: number) => points && factors.push({ label, points });
  add(`Source: ${sourceType ?? "other"}`, SOURCE_POINTS[sourceType ?? "other"] ?? 5);
  add(`Timeline: ${lead.purchaseTimeline}`, TIMELINE_POINTS[lead.purchaseTimeline as Timeline] ?? 5);
  if (lead.maxBudget || lead.minBudget) add("Budget shared", 10);
  if (matchCount > 0) add("Budget fits live inventory", Math.min(10, 4 + matchCount * 2));
  if (lead.localityId) add("Locality known", 8);
  if (lead.configuration || lead.propertyType) add("Requirement known", 6);
  if (lead.email) add("Email shared", 4);
  if (completedVisits) add("Completed site visit", 15);
  if (lead.status === "negotiation") add("In negotiation", 10);
  if (inboundReplies) add("Replied to outreach", Math.min(8, inboundReplies * 4));
  if (lead.duplicateCount) add("Repeat enquiry", Math.min(10, lead.duplicateCount * 5));
  const last = lead.lastActivityAt ?? lead.createdAt;
  const idleDays = last ? (now.getTime() - new Date(last).getTime()) / 86_400_000 : 0;
  if (idleDays > 30) add("Silent 30+ days", -20);
  else if (idleDays > 14) add("Silent 14+ days", -10);
  const score = Math.max(0, Math.min(100, factors.reduce((s, f) => s + f.points, 0)));
  const temperature: "hot" | "warm" | "cold" = score >= 75 ? "hot" : score >= 45 ? "warm" : "cold";
  return { score, temperature, factors };
}

// ---------- Inventory matching ----------

export function matchProperties(lead: Lead, properties: Property[], localities: Locality[], limit = 5) {
  const locById = new Map(localities.map((l) => [l.id, l]));
  const leadLoc = lead.localityId ? locById.get(lead.localityId) : undefined;
  const budgetMax = Number(lead.maxBudget || 0);
  const budgetMin = Number(lead.minBudget || 0);
  const wantBhk = (lead.configuration ?? "").match(/(\d)\s*bhk/i)?.[1];

  return properties
    .filter((p) => p.status === "active" && (p.availableUnits ?? 1) > 0)
    .map((p) => {
      let score = 0;
      const reasons: string[] = [];
      const loc = locById.get(p.localityId);
      if (leadLoc && p.localityId === leadLoc.id) { score += 40; reasons.push(`In ${leadLoc.name}`); }
      else if (leadLoc?.zone && loc?.zone === leadLoc.zone) { score += 20; reasons.push(`Same zone (${loc.zone})`); }
      const pMin = Number(p.minPrice);
      const pMax = Number(p.maxPrice);
      if (budgetMax) {
        if (pMin <= budgetMax * 1.05 && pMax >= (budgetMin || budgetMax * 0.7)) { score += 30; reasons.push("Within budget"); }
        else if (pMin <= budgetMax * 1.15) { score += 12; reasons.push("Slight stretch on budget"); }
        else score -= 25;
      }
      if (lead.propertyType && p.propertyType === lead.propertyType) { score += 15; reasons.push(`${p.propertyType}`); }
      else if (lead.propertyType && p.propertyType !== lead.propertyType) score -= 20;
      if (wantBhk && p.configuration && p.configuration.includes(wantBhk)) { score += 15; reasons.push(`${wantBhk} BHK available`); }
      return { property: p, score: Math.max(0, Math.min(100, score)), reason: reasons.join(" · ") };
    })
    .filter((m) => m.score >= 40)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// ---------- Routing ----------

export type RoutingDecision = { profileId: number; ruleId: number | null; reason: string } | null;

export function pickAssignee(
  localityId: number | null,
  rules: Assignment[],
  profiles: Profile[],
  openLoad: Map<number, number>,
  excludeProfileId?: number | null,
): RoutingDecision {
  const active = profiles.filter((p) => p.isActive && p.id !== excludeProfileId);
  if (!active.length) return null;
  const hasRoom = (p: Profile) => (openLoad.get(p.id) ?? 0) < p.maxOpenLeads;
  const byId = new Map(active.map((p) => [p.id, p]));
  const lastAssigned = (ruleList: Assignment[], pid: number) =>
    ruleList.find((r) => r.salesProfileId === pid)?.lastAssignedAt?.getTime?.() ?? 0;

  const candidates = rules
    .filter((r) => r.isActive && r.localityId === localityId && byId.has(r.salesProfileId) && hasRoom(byId.get(r.salesProfileId)!))
    .sort((a, b) => a.priority - b.priority);

  if (candidates.length) {
    const tier = candidates.filter((r) => r.priority === candidates[0].priority);
    const mode = tier[0].routingMode;
    let chosen: Assignment;
    if (mode === "direct") chosen = tier[0];
    else if (mode === "round_robin")
      chosen = [...tier].sort((a, b) => (a.lastAssignedAt?.getTime?.() ?? 0) - (b.lastAssignedAt?.getTime?.() ?? 0))[0];
    else
      chosen = [...tier].sort(
        (a, b) => (openLoad.get(a.salesProfileId) ?? 0) - (openLoad.get(b.salesProfileId) ?? 0) || lastAssigned(tier, a.salesProfileId) - lastAssigned(tier, b.salesProfileId),
      )[0];
    const name = byId.get(chosen.salesProfileId)!.displayName;
    return { profileId: chosen.salesProfileId, ruleId: chosen.id, reason: `${mode.replace("_", "-")} locality routing → ${name}` };
  }

  const pool = active.filter(hasRoom);
  const fallback = (pool.length ? pool : active).sort((a, b) => (openLoad.get(a.id) ?? 0) - (openLoad.get(b.id) ?? 0))[0];
  return {
    profileId: fallback.id,
    ruleId: null,
    reason: pool.length ? `Least-loaded agent → ${fallback.displayName}` : `Everyone at capacity; least-loaded → ${fallback.displayName}`,
  };
}

// ---------- Rule conditions ----------

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), obj);
}

export function evaluateConditions(conditions: RuleCondition[], context: Record<string, unknown>): boolean {
  return conditions.every((c) => {
    const v = getPath(context, c.field);
    switch (c.op) {
      case "eq": return v === c.value;
      case "neq": return v !== c.value;
      case "in": return Array.isArray(c.value) && c.value.includes(v);
      case "nin": return Array.isArray(c.value) && !c.value.includes(v);
      case "gte": return typeof v === "number" && v >= Number(c.value);
      case "lte": return typeof v === "number" && v <= Number(c.value);
      case "exists": return c.value === false ? v === null || v === undefined || v === "" : v !== null && v !== undefined && v !== "";
      case "contains": return Array.isArray(v) ? v.includes(c.value) : String(v ?? "").toLowerCase().includes(String(c.value).toLowerCase());
      default: return false;
    }
  });
}

/** Fills {{placeholders}}; unknown keys become empty strings. */
export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>) {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] === null || vars[k] === undefined ? "" : String(vars[k]))).replace(/\n{3,}/g, "\n\n").trim();
}

// ---------- Inbound payload mapping ----------

const FIELD_ALIASES: Record<string, string[]> = {
  name: ["name", "full_name", "fullname", "customer_name", "buyer_name", "contact_name", "lead_name", "your_name"],
  firstName: ["first_name", "firstname"],
  lastName: ["last_name", "lastname", "surname"],
  phone: ["phone", "mobile", "mobile_number", "phone_number", "contact", "contact_number", "whatsapp", "whatsapp_number", "mobileno", "cell"],
  email: ["email", "email_address", "emailid", "e_mail"],
  locality: ["locality", "location", "area", "preferred_location", "preferred_locality", "project_location", "sublocality", "micromarket"],
  budget: ["budget", "budget_range", "price", "max_budget", "price_range"],
  project: ["project", "project_name", "property", "property_name", "listing", "listing_name"],
  configuration: ["configuration", "bhk", "unit_type", "property_config", "requirement", "bedrooms"],
  propertyType: ["property_type", "type", "category"],
  timeline: ["timeline", "purchase_timeline", "when", "buying_timeline", "possession"],
  message: ["message", "comments", "comment", "remarks", "query", "notes", "description"],
  leadType: ["lead_type", "purpose", "intent"],
  utmSource: ["utm_source"],
  utmCampaign: ["utm_campaign", "campaign", "campaign_name", "ad_name", "form_name"],
  sourceReference: ["lead_id", "leadgen_id", "enquiry_id", "reference", "ref"],
};

export type InboundLead = {
  name: string;
  phone: string;
  email?: string;
  locality?: string;
  budget?: string;
  project?: string;
  configuration?: string;
  propertyType?: string;
  timeline?: string;
  message?: string;
  leadType?: string;
  utmSource?: string;
  utmCampaign?: string;
  sourceReference?: string;
};

export function mapInboundPayload(payload: Record<string, unknown>): InboundLead {
  // Facebook-style [{name, values:[..]}] field_data lists flatten to key/value too.
  const flat: Record<string, unknown> = {};
  const fieldData = (payload.field_data ?? payload.fields) as unknown;
  if (Array.isArray(fieldData))
    for (const f of fieldData as { name?: string; values?: unknown[]; value?: unknown }[])
      if (f?.name) flat[f.name] = Array.isArray(f.values) ? f.values[0] : f.value;
  for (const [k, v] of Object.entries(payload)) if (v !== null && typeof v !== "object") flat[k] = v;
  const lower = Object.fromEntries(Object.entries(flat).map(([k, v]) => [k.toLowerCase().replace(/[\s-]+/g, "_"), v]));
  const pick = (key: string) => {
    for (const alias of FIELD_ALIASES[key]) {
      const v = lower[alias];
      if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
    }
    return undefined;
  };
  const name = pick("name") ?? [pick("firstName"), pick("lastName")].filter(Boolean).join(" ");
  return {
    name: name || "Unknown enquiry",
    phone: pick("phone") ?? "",
    email: pick("email"),
    locality: pick("locality"),
    budget: pick("budget"),
    project: pick("project"),
    configuration: pick("configuration"),
    propertyType: pick("propertyType"),
    timeline: pick("timeline"),
    message: pick("message"),
    leadType: pick("leadType"),
    utmSource: pick("utmSource"),
    utmCampaign: pick("utmCampaign"),
    sourceReference: pick("sourceReference"),
  };
}

export function guessTimeline(text: string | undefined): Timeline {
  const t = normalizeText(text);
  if (!t) return "unknown";
  if (/immediate|asap|urgent|ready to move|now|this week/.test(t)) return "immediate";
  if (/30 days|1 month|one month|this month/.test(t)) return "within_30_days";
  if (/[1-3] ?(?:3 )?months?|quarter|1 3/.test(t)) return "one_to_three_months";
  if (/[3-6] ?months?|3 6/.test(t)) return "three_to_six_months";
  if (/year|6|later|exploring|just looking/.test(t)) return "six_plus_months";
  return "unknown";
}

export function guessPropertyType(text: string | undefined) {
  const t = normalizeText(text);
  if (!t) return null;
  if (/villa|independent|duplex/.test(t)) return "villa" as const;
  if (/plot|land|open/.test(t)) return t.includes("land") ? ("land" as const) : ("plot" as const);
  if (/office|commercial|it space/.test(t)) return /office/.test(t) ? ("office" as const) : ("commercial" as const);
  if (/shop|retail|showroom/.test(t)) return "retail" as const;
  if (/flat|apartment|bhk|condo/.test(t)) return "apartment" as const;
  return null;
}

export function guessConfiguration(...texts: (string | undefined)[]) {
  for (const t of texts) {
    const m = String(t ?? "").match(/(\d(?:\.5)?)\s*-?\s*bhk/i);
    if (m) return `${m[1]} BHK`;
  }
  return null;
}
