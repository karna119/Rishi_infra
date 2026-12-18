// Native adapters for the channels Hyderabad leads actually come from.
// Each turns a provider payload into the common InboundLead shape used by captureInbound().
import { guessConfiguration, mapInboundPayload, type InboundLead } from "./engine";

// ---------------------------------------------------------------- Google Ads lead form extensions
// Google POSTs JSON: { lead_id, google_key, campaign_id, is_test, user_column_data: [{ column_id, column_name, string_value }] }

const GOOGLE_COLUMNS: Record<string, keyof InboundLead> = {
  FULL_NAME: "name",
  PHONE_NUMBER: "phone",
  EMAIL: "email",
  CITY: "locality",
  STREET_ADDRESS: "locality",
  POSTAL_CODE: "locality",
};

export type GoogleAdsLeadBody = {
  lead_id?: string;
  google_key?: string;
  campaign_id?: number | string;
  form_id?: number | string;
  is_test?: boolean;
  user_column_data?: { column_id?: string; column_name?: string; string_value?: string }[];
};

export function parseGoogleAdsLead(body: GoogleAdsLeadBody): InboundLead {
  const flat: Record<string, string> = {};
  const extra: string[] = [];
  let first = "", last = "";
  for (const col of body.user_column_data ?? []) {
    const v = String(col.string_value ?? "").trim();
    if (!v) continue;
    const id = String(col.column_id ?? "").toUpperCase();
    if (id === "FIRST_NAME") first = v;
    else if (id === "LAST_NAME") last = v;
    else if (GOOGLE_COLUMNS[id] && !flat[GOOGLE_COLUMNS[id]]) flat[GOOGLE_COLUMNS[id]] = v;
    else if (col.column_name) {
      // Custom questions ("Preferred location", "Budget", "BHK") go through the normal alias mapper.
      flat[col.column_name] = v;
      extra.push(`${col.column_name}: ${v}`);
    }
  }
  const mapped = mapInboundPayload(flat);
  return {
    ...mapped,
    name: flat.name || [first, last].filter(Boolean).join(" ") || "Google Ads enquiry",
    phone: flat.phone ?? mapped.phone,
    email: flat.email ?? mapped.email,
    locality: mapped.locality ?? flat.locality,
    message: [mapped.message, ...extra].filter(Boolean).join("\n") || undefined,
    utmSource: "google_ads",
    utmCampaign: body.campaign_id ? `campaign ${body.campaign_id}` : undefined,
    sourceReference: body.lead_id ? `gads:${body.lead_id}` : undefined,
  };
}

// ---------------------------------------------------------------- Meta (Facebook/Instagram) Lead Ads
// The webhook only carries a leadgen_id; the answers are fetched from the Graph API with a Page token.

export type MetaLeadgenChange = { leadgen_id?: string; form_id?: string; ad_id?: string; page_id?: string; created_time?: number };

export function extractMetaLeadgenIds(body: unknown): MetaLeadgenChange[] {
  const out: MetaLeadgenChange[] = [];
  for (const entry of (body as { entry?: { changes?: { field?: string; value?: MetaLeadgenChange }[] }[] })?.entry ?? [])
    for (const change of entry.changes ?? []) if (change.field === "leadgen" && change.value?.leadgen_id) out.push(change.value);
  return out;
}

export type MetaLead = { id: string; field_data?: { name: string; values: string[] }[]; ad_name?: string; campaign_name?: string; form_id?: string; platform?: string; is_organic?: boolean };

export function metaLeadToInbound(lead: MetaLead): InboundLead {
  const mapped = mapInboundPayload({ field_data: lead.field_data ?? [] });
  const answers = (lead.field_data ?? []).map((f) => `${f.name.replace(/_/g, " ")}: ${f.values?.[0] ?? ""}`);
  return {
    ...mapped,
    configuration: mapped.configuration ?? guessConfiguration(answers.join(" ")) ?? undefined,
    message: [mapped.message, ...answers.filter((a) => !/full name|phone|email/i.test(a))].filter(Boolean).join("\n") || undefined,
    utmSource: lead.platform === "ig" ? "instagram" : "facebook",
    utmCampaign: lead.campaign_name ?? lead.ad_name,
    sourceReference: `meta:${lead.id}`,
  };
}

export async function fetchMetaLead(leadgenId: string): Promise<MetaLead> {
  const token = process.env.META_PAGE_ACCESS_TOKEN;
  if (!token) throw new Error("META_PAGE_ACCESS_TOKEN is not set");
  const version = process.env.META_GRAPH_VERSION ?? "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(leadgenId)}?fields=field_data,ad_name,campaign_name,form_id,platform,is_organic&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const json = (await res.json()) as MetaLead & { error?: { message?: string } };
  if (!res.ok || json.error) throw new Error(json.error?.message ?? `Graph API HTTP ${res.status}`);
  return json;
}

// ---------------------------------------------------------------- Portal lead emails
// 99acres, MagicBricks, Housing.com, NoBroker, Square Yards etc. email each enquiry to the
// advertiser. Forward those emails to an inbound-parse service (Mailgun routes, Cloudflare Email
// Workers, Zapier Email Parser…) that POSTs them to /api/leads/email.

const PORTALS: [RegExp, string][] = [
  [/99acres/i, "99acres"],
  [/magicbricks/i, "MagicBricks"],
  [/housing\.com|\bhousing\b/i, "Housing.com"],
  [/nobroker/i, "NoBroker"],
  [/squareyards|square yards/i, "Square Yards"],
  [/commonfloor/i, "CommonFloor"],
  [/makaan/i, "Makaan"],
  [/proptiger/i, "PropTiger"],
];

const EMAIL_KEYS: Record<string, string[]> = {
  name: ["name", "contact name", "buyer name", "customer name", "client name", "sender name", "enquirer", "user name"],
  phone: ["mobile", "phone", "mobile no", "mobile number", "phone number", "contact number", "contact no", "contact"],
  email: ["email", "email id", "e mail", "email address"],
  project: ["project", "project name", "property", "property name", "listing", "property id", "society"],
  locality: ["locality", "location", "area", "city", "sublocality", "property location"],
  budget: ["budget", "price", "price range", "expected price"],
  configuration: ["bhk", "configuration", "requirement", "property type", "unit type", "bedrooms"],
  message: ["message", "query", "remarks", "comments", "details"],
};

function htmlToText(html: string) {
  return html
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<\/t[dh]>/gi, ": ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, " ");
}

export type InboundEmail = { from?: string; subject?: string; text?: string; html?: string };

export function parseLeadEmail(mail: InboundEmail): { lead: InboundLead; source: string } | null {
  const text = (mail.text && mail.text.trim() ? mail.text : htmlToText(mail.html ?? "")).replace(/\r/g, "");
  const haystack = `${mail.from ?? ""}\n${mail.subject ?? ""}\n${text}`;
  const source = PORTALS.find(([re]) => re.test(haystack))?.[1] ?? "Email enquiry";
  const found: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const m = raw.match(/^\s*[*•-]?\s*([A-Za-z][A-Za-z .\/()]{1,30}?)\s*[:\-–]\s*(.+?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
    for (const [field, aliases] of Object.entries(EMAIL_KEYS))
      if (!found[field] && aliases.includes(key)) found[field] = m[2].trim();
  }
  const phone = found.phone?.match(/\+?[\d][\d\s-]{8,}\d/)?.[0] ?? haystack.match(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/)?.[0] ?? "";
  const email =
    found.email?.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] ??
    text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g)?.find((e) => !/noreply|no-reply|99acres|magicbricks|housing\.com|nobroker|squareyards|alerts?@/i.test(e));
  if (!phone && !email) return null; // not a lead email (newsletter, invoice…)
  const subjectProject = mail.subject?.match(/(?:for|on|in)\s+(.+?)(?:\s*[-|–]|$)/i)?.[1];
  return {
    source,
    lead: {
      name: found.name ?? "Portal enquiry",
      phone,
      email,
      project: found.project ?? subjectProject,
      locality: found.locality,
      budget: found.budget,
      configuration: found.configuration ? guessConfiguration(found.configuration) ?? found.configuration : guessConfiguration(mail.subject, text) ?? undefined,
      message: found.message ?? mail.subject,
      utmSource: source.toLowerCase(),
    },
  };
}
