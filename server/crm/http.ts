// Express endpoints for machines: lead webhooks, WhatsApp, and the automation sweep.
import crypto from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import { sdk } from "../_core/sdk";
import { mapInboundPayload } from "./engine";
import { extractMetaLeadgenIds, fetchMetaLead, metaLeadToInbound, parseGoogleAdsLead, parseLeadEmail, type GoogleAdsLeadBody } from "./sources";
import { getRepo } from "./repo";
import { ensureDemoCredentials, ensureReferenceData, seedDemo } from "./seed";
import * as svc from "./service";

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Text fields of a multipart/form-data body (Mailgun / SendGrid inbound parse). Files are ignored. */
export function parseMultipartFields(raw: Buffer, contentType: string): Record<string, string> {
  const boundary = contentType.match(/boundary="?([^";]+)"?/i)?.[1];
  if (!boundary) return {};
  const out: Record<string, string> = {};
  for (const part of raw.toString("utf8").split(`--${boundary}`)) {
    const [head, ...rest] = part.split(/\r?\n\r?\n/);
    const name = head?.match(/name="([^"]+)"/)?.[1];
    if (!name || /filename=/i.test(head)) continue;
    out[name] = rest.join("\n\n").replace(/\r?\n$/, "");
  }
  return out;
}

async function tokenOk(req: Request) {
  const token = String(req.headers["x-webhook-token"] ?? req.query.token ?? "");
  const expected = await svc.ensureWebhookToken();
  return Boolean(token) && safeEqual(token, expected);
}

function metaSignatureOk(req: Request) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return true;
  const raw = (req as Request & { rawBody?: Buffer }).rawBody;
  const sig = String(req.headers["x-hub-signature-256"] ?? "");
  return Boolean(raw) && safeEqual(sig, `sha256=${crypto.createHmac("sha256", secret).update(raw!).digest("hex")}`);
}

export function registerCrmRoutes(app: Express) {
  /**
   * Google Ads lead form extension webhook. In Google Ads: Asset → Lead form → Export leads →
   * Webhook URL = /api/leads/google-ads, Key = GOOGLE_ADS_WEBHOOK_KEY (or the workspace webhook token).
   */
  app.post("/api/leads/google-ads", async (req, res) => {
    const body = (req.body ?? {}) as GoogleAdsLeadBody;
    const expected = process.env.GOOGLE_ADS_WEBHOOK_KEY || (await svc.ensureWebhookToken());
    if (!body.google_key || !safeEqual(String(body.google_key), expected)) return res.status(401).json({});
    try {
      const lead = parseGoogleAdsLead(body);
      if (body.is_test) lead.name = `[Test] ${lead.name}`;
      if (lead.phone || lead.email) await svc.captureInbound(lead, "Google Ads");
      res.status(200).json({});
    } catch (error) {
      console.error("[CRM] Google Ads lead failed", error);
      res.status(500).json({});
    }
  });

  /**
   * Meta (Facebook + Instagram) Lead Ads. Subscribe your Page to the "leadgen" webhook field with
   * callback /api/leads/meta and verify token META_VERIFY_TOKEN; set META_PAGE_ACCESS_TOKEN
   * (with leads_retrieval) so the answers can be fetched.
   */
  app.get("/api/leads/meta", (req, res) => {
    const verify = process.env.META_VERIFY_TOKEN;
    if (verify && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verify) return res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    res.sendStatus(403);
  });
  app.post("/api/leads/meta", async (req, res) => {
    if (!metaSignatureOk(req)) return res.sendStatus(401);
    res.sendStatus(200); // Meta expects a fast 200 and retries otherwise
    for (const change of extractMetaLeadgenIds(req.body)) {
      try {
        const lead = metaLeadToInbound(await fetchMetaLead(change.leadgen_id!));
        await svc.captureInbound(lead, "Meta Ads");
      } catch (error) {
        console.error(`[CRM] Meta lead ${change.leadgen_id} failed`, (error as Error).message);
      }
    }
  });

  /**
   * Portal lead emails (99acres, MagicBricks, Housing.com, NoBroker, Square Yards…).
   * Forward the alerts to an inbound-email service that POSTs here:
   *   /api/leads/email?token=<webhook token>
   * Accepts JSON {from, subject, text, html}, Mailgun fields (sender, subject, body-plain, body-html)
   * or SendGrid Inbound Parse (multipart: from, subject, text, html).
   */
  app.post("/api/leads/email", express.raw({ type: "multipart/form-data", limit: "25mb" }), async (req, res) => {
    if (!(await tokenOk(req))) return res.status(401).json({ error: "Invalid webhook token" });
    const ct = String(req.headers["content-type"] ?? "");
    const f: Record<string, unknown> = Buffer.isBuffer(req.body) ? parseMultipartFields(req.body, ct) : (req.body ?? {});
    const parsed = parseLeadEmail({
      from: String(f.from ?? f.sender ?? f.From ?? ""),
      subject: String(f.subject ?? f.Subject ?? ""),
      text: String(f.text ?? f["body-plain"] ?? f["stripped-text"] ?? f.TextBody ?? ""),
      html: String(f.html ?? f["body-html"] ?? f.HtmlBody ?? ""),
    });
    if (!parsed) return res.status(200).json({ ok: false, reason: "No phone or email found — not a lead email" });
    try {
      const { lead, duplicate } = await svc.captureInbound(parsed.lead, parsed.source);
      res.status(201).json({ ok: true, id: lead.publicId, source: parsed.source, duplicate });
    } catch (error) {
      console.error("[CRM] email lead failed", error);
      res.status(500).json({ error: "Could not capture lead" });
    }
  });

  /**
   * Universal lead webhook. Works with website forms, Zapier/Make, portal email parsers,
   * Facebook-style field_data, Google Ads lead-form extensions and CSV-to-webhook tools.
   *   POST /api/leads/inbound?source=99acres   (header x-webhook-token or ?token=)
   */
  app.post("/api/leads/inbound", async (req: Request, res: Response) => {
    try {
      const token = String(req.headers["x-webhook-token"] ?? req.query.token ?? "");
      const expected = await svc.ensureWebhookToken();
      if (!token || !safeEqual(token, expected)) return res.status(401).json({ error: "Invalid webhook token" });
      const body = req.body as unknown;
      const items: Record<string, unknown>[] = Array.isArray(body) ? body : Array.isArray((body as { leads?: unknown })?.leads) ? (body as { leads: Record<string, unknown>[] }).leads : [body as Record<string, unknown>];
      if (items.length > 500) return res.status(413).json({ error: "Send at most 500 leads per request" });
      const results = [];
      for (const item of items) {
        const mapped = mapInboundPayload(item ?? {});
        if (!mapped.phone && !mapped.email) {
          results.push({ ok: false, error: "phone or email is required" });
          continue;
        }
        const source = String(req.query.source ?? item.source ?? item.lead_source ?? item.platform ?? "Website");
        const { lead, duplicate } = await svc.captureInbound(mapped, source);
        results.push({ ok: true, id: lead.publicId, duplicate, assignedTo: lead.assignedTo, score: lead.score });
      }
      res.status(201).json(Array.isArray(body) || items.length > 1 ? { results } : results[0]);
    } catch (error) {
      console.error("[CRM] inbound lead failed", error);
      res.status(500).json({ error: "Could not capture lead" });
    }
  });

  // WhatsApp Cloud API webhook verification.
  app.get("/api/whatsapp/webhook", (req, res) => {
    const verify = process.env.WHATSAPP_VERIFY_TOKEN;
    if (verify && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verify) return res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    res.sendStatus(403);
  });

  // Incoming WhatsApp messages and delivery receipts.
  app.post("/api/whatsapp/webhook", async (req, res) => {
    const secret = process.env.WHATSAPP_APP_SECRET;
    if (secret) {
      const raw = (req as Request & { rawBody?: Buffer }).rawBody;
      const sig = String(req.headers["x-hub-signature-256"] ?? "");
      const expected = raw ? `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}` : "";
      if (!raw || !safeEqual(sig, expected)) return res.sendStatus(401);
    }
    res.sendStatus(200); // acknowledge fast; Meta retries slow webhooks
    try {
      const repo = await getRepo();
      for (const entry of req.body?.entry ?? [])
        for (const change of entry.changes ?? []) {
          const value = change.value ?? {};
          const names = new Map<string, string>((value.contacts ?? []).map((c: { wa_id: string; profile?: { name?: string } }) => [c.wa_id, c.profile?.name ?? ""]));
          for (const m of value.messages ?? []) {
            const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? `[${m.type}]`;
            await svc.recordInboundMessage(m.from, text, m.id, { profileName: names.get(m.from), adHeadline: m.referral?.headline, adSourceUrl: m.referral?.source_url });
          }
          for (const s of value.statuses ?? []) {
            const msg = (await repo.all("outboundMessages", { providerMessageId: s.id }))[0];
            if (msg && s.status === "failed") await repo.update("outboundMessages", msg.id, { status: "failed", error: s.errors?.[0]?.title ?? "Delivery failed" });
          }
        }
    } catch (error) {
      console.error("[CRM] WhatsApp webhook failed", error);
    }
  });

  // Called by the platform heartbeat (cron user) or any external cron with AUTOMATION_SECRET.
  app.post("/api/scheduled/automation-sweep", async (req, res) => {
    let allowed = false;
    const secret = process.env.AUTOMATION_SECRET;
    if (secret && safeEqual(String(req.headers["x-automation-secret"] ?? ""), secret)) allowed = true;
    if (!allowed) {
      try {
        const user = await sdk.authenticateRequest(req);
        allowed = Boolean(user?.isCron || user?.role === "admin");
      } catch {
        allowed = false;
      }
    }
    if (!allowed) return res.sendStatus(401);
    try {
      res.json(await svc.runSweep());
    } catch (error) {
      console.error("[CRM] sweep failed", error);
      res.status(500).json({ error: "Sweep failed" });
    }
  });
}

let timer: NodeJS.Timeout | null = null;

/** Prepares reference data, seeds the demo desk when appropriate, and starts the in-process scheduler. */
export async function initCrm() {
  try {
    const repo = await getRepo();
    await ensureReferenceData(repo);
    const wantDemo = process.env.CRM_SEED_DEMO ? process.env.CRM_SEED_DEMO === "true" : repo.kind === "memory";
    if (wantDemo) {
      await seedDemo(repo);
      await ensureDemoCredentials(repo);
    }
    await svc.ensureWebhookToken();
    console.log(`[CRM] Ready (${repo.kind} store${wantDemo ? ", demo data" : ""}).`);
  } catch (error) {
    console.error("[CRM] Initialisation failed — have migrations been applied (pnpm db:migrate)?", error);
    return;
  }
  const interval = Number(process.env.AUTOMATION_SWEEP_INTERVAL_MS ?? 300_000);
  if (interval > 0 && !timer) {
    const tick = () =>
      svc
        .runSweep()
        .then((s) => {
          const total = s.slaBreaches + s.overdueTasks + s.visitReminders + s.quietLeads + s.messagesSent + s.digests;
          if (total) console.log("[CRM] sweep", JSON.stringify(s));
        })
        .catch((e) => console.error("[CRM] sweep failed", e));
    setTimeout(tick, 3_000);
    timer = setInterval(tick, interval);
    timer.unref?.();
  }
}
