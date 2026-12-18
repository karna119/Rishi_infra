// Shared CRM vocabulary used by both the server and the client.

export const LEAD_STATUSES = ["new", "contacted", "qualified", "site_visit", "negotiation", "won", "lost", "nurture"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const OPEN_STATUSES: LeadStatus[] = ["new", "contacted", "qualified", "site_visit", "negotiation"];

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  site_visit: "Site visit",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  nurture: "Nurture",
};

export const PROPERTY_TYPES = ["apartment", "villa", "plot", "commercial", "office", "retail", "land"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const TIMELINES = ["immediate", "within_30_days", "one_to_three_months", "three_to_six_months", "six_plus_months", "unknown"] as const;
export type Timeline = (typeof TIMELINES)[number];
export const TIMELINE_LABEL: Record<Timeline, string> = {
  immediate: "Immediate",
  within_30_days: "Within 30 days",
  one_to_three_months: "1–3 months",
  three_to_six_months: "3–6 months",
  six_plus_months: "6+ months",
  unknown: "Not known",
};

export const LEAD_TYPES = ["buyer", "investor", "tenant", "commercial"] as const;
export const TASK_TYPES = ["call", "email", "whatsapp", "site_visit", "meeting", "follow_up", "document"] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const VISIT_STATUSES = ["scheduled", "confirmed", "completed", "cancelled", "no_show", "rescheduled"] as const;
export const VISIT_OUTCOMES = ["interested", "needs_follow_up", "not_interested", "negotiation_started", "unknown"] as const;
export type VisitOutcome = (typeof VISIT_OUTCOMES)[number];

export const ACTIVITY_TYPES = ["call", "email", "whatsapp", "meeting", "note", "stage_change", "assignment", "system"] as const;
export const CHANNELS = ["whatsapp", "email", "sms"] as const;
export type Channel = (typeof CHANNELS)[number];

export const TRIGGERS = [
  "lead_created",
  "re_enquiry",
  "status_changed",
  "visit_scheduled",
  "visit_upcoming",
  "visit_completed",
  "visit_no_show",
  "task_overdue",
  "sla_breached",
  "no_activity",
  "inbound_message",
] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const TRIGGER_LABEL: Record<Trigger, string> = {
  lead_created: "New lead arrives",
  re_enquiry: "Existing lead enquires again",
  status_changed: "Stage changes",
  visit_scheduled: "Site visit booked",
  visit_upcoming: "Site visit is coming up",
  visit_completed: "Site visit completed",
  visit_no_show: "Buyer misses a visit",
  task_overdue: "Follow-up becomes overdue",
  sla_breached: "First response SLA missed",
  no_activity: "Lead goes quiet",
  inbound_message: "Buyer replies on WhatsApp",
};

/** Condition: compare a field of the event context with a value. */
export type RuleCondition = {
  field: string;
  op: "eq" | "neq" | "in" | "nin" | "gte" | "lte" | "exists" | "contains";
  value?: unknown;
};

export type RuleAction =
  | { type: "assign" }
  | { type: "rescore" }
  | { type: "match_properties" }
  | { type: "send_message"; templateKey: string }
  | { type: "create_task"; taskType: TaskType; title: string; dueInMinutes: number; priority: TaskPriority; businessHours?: boolean }
  | { type: "notify"; target: "owner" | "admins"; title: string; message: string; kind?: string }
  | { type: "set_status"; status: LeadStatus; reason?: string }
  | { type: "set_next_action"; text: string; actionType: TaskType; dueInMinutes: number }
  | { type: "escalate"; reassign: boolean }
  | { type: "add_tag"; tag: string }
  | { type: "advance_nurture" };

export const ACTION_LABEL: Record<RuleAction["type"], string> = {
  assign: "Auto-assign to the right agent",
  rescore: "Re-score the lead",
  match_properties: "Match inventory",
  send_message: "Send message",
  create_task: "Create task",
  notify: "Notify",
  set_status: "Move stage",
  set_next_action: "Set next action",
  escalate: "Escalate",
  add_tag: "Tag lead",
  advance_nurture: "Advance nurture drip",
};

const CRORE = 1_00_00_000;
const LAKH = 1_00_000;

/** Concise Indian currency: ₹1.25 Cr, ₹95 L, ₹45,000. */
export function formatINR(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= CRORE) return `₹${trimZeros((n / CRORE).toFixed(2))} Cr`;
  if (n >= LAKH) return `₹${trimZeros((n / LAKH).toFixed(1))} L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function formatBudgetRange(min: number | string | null | undefined, max: number | string | null | undefined): string {
  const lo = Number(min || 0);
  const hi = Number(max || 0);
  if (!lo && !hi) return "—";
  if (!lo || lo === hi) return formatINR(hi || lo);
  if (!hi) return `${formatINR(lo)}+`;
  return `${formatINR(lo)}–${formatINR(hi).replace("₹", "")}`;
}

function trimZeros(s: string) {
  return s.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}
