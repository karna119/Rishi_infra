import { beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import { extractMetaLeadgenIds, metaLeadToInbound, parseGoogleAdsLead, parseLeadEmail } from "./crm/sources";
import { parseMultipartFields, registerCrmRoutes } from "./crm/http";
import { MemoryRepo, setRepo } from "./crm/repo";
import { ensureReferenceData } from "./crm/seed";
import * as svc from "./crm/service";

describe("lead source adapters", () => {
  it("parses Google Ads lead form payloads", () => {
    const lead = parseGoogleAdsLead({
      lead_id: "abc", google_key: "k", campaign_id: 42,
      user_column_data: [
        { column_id: "FULL_NAME", string_value: "Ravi Teja" },
        { column_id: "PHONE_NUMBER", string_value: "+919876543210" },
        { column_id: "EMAIL", string_value: "ravi@example.com" },
        { column_name: "Preferred location", column_id: "x1", string_value: "Kondapur" },
        { column_name: "Budget", column_id: "x2", string_value: "90 L" },
      ],
    });
    expect(lead).toMatchObject({ name: "Ravi Teja", phone: "+919876543210", email: "ravi@example.com", locality: "Kondapur", budget: "90 L", sourceReference: "gads:abc" });
  });

  it("reads Meta leadgen webhooks and Graph lead data", () => {
    const ids = extractMetaLeadgenIds({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "123", form_id: "9" } }] }] });
    expect(ids[0].leadgen_id).toBe("123");
    const lead = metaLeadToInbound({ id: "123", platform: "ig", campaign_name: "Kokapet launch", field_data: [{ name: "full_name", values: ["Asha"] }, { name: "phone_number", values: ["+919812345678"] }, { name: "which_bhk_are_you_looking_for?", values: ["3 BHK"] }] });
    expect(lead).toMatchObject({ name: "Asha", phone: "+919812345678", configuration: "3 BHK", utmSource: "instagram", utmCampaign: "Kokapet launch", sourceReference: "meta:123" });
  });

  it("parses portal lead emails", () => {
    const res = parseLeadEmail({
      from: "99acres <noreply@99acres.com>",
      subject: "New enquiry for My Home Mangala - 3 BHK",
      text: "Dear Advertiser,\nYou have received a response.\nName : Kiran Kumar\nMobile : +91-9848012345\nEmail : kiran.k@example.com\nLocation: Gachibowli\nBudget: 1.1 Cr\n",
    })!;
    expect(res.source).toBe("99acres");
    expect(res.lead).toMatchObject({ name: "Kiran Kumar", phone: "+91-9848012345", email: "kiran.k@example.com", locality: "Gachibowli", budget: "1.1 Cr", configuration: "3 BHK", project: "My Home Mangala" });
    const html = parseLeadEmail({ from: "alerts@magicbricks.com", subject: "Lead", html: "<table><tr><td>Name</td><td>Sana</td></tr><tr><td>Mobile</td><td>9700012345</td></tr></table>" })!;
    expect(html.source).toBe("MagicBricks");
    expect(html.lead.phone).toContain("9700012345");
    expect(parseLeadEmail({ from: "news@99acres.com", subject: "Market trends", text: "Prices rose 4%" })).toBeNull();
  });

  it("reads multipart inbound-parse bodies", () => {
    const b = "XYZ";
    const raw = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="subject"\r\n\r\nNew lead\r\n--${b}\r\nContent-Disposition: form-data; name="text"\r\n\r\nName: A\nMobile: 9700000001\r\n--${b}--\r\n`);
    expect(parseMultipartFields(raw, `multipart/form-data; boundary=${b}`)).toMatchObject({ subject: "New lead", text: "Name: A\nMobile: 9700000001" });
  });
});

describe("lead source endpoints", () => {
  let repo: MemoryRepo;
  let base = "";
  let token = "";
  beforeEach(async () => {
    repo = new MemoryRepo();
    setRepo(repo);
    svc.clock.now = () => new Date("2026-12-15T06:00:00Z");
    await ensureReferenceData(repo);
    const u = await repo.insert("users", { openId: "a", name: "Agent", role: "admin" });
    await repo.insert("salesProfiles", { userId: u.id, displayName: "Agent" });
    token = await svc.ensureWebhookToken();
    const app = express();
    app.use(express.json({ verify: (req, _r, buf) => { (req as { rawBody?: Buffer }).rawBody = buf; } }));
    app.use(express.urlencoded({ extended: true }));
    registerCrmRoutes(app);
    const server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  it("captures Google Ads leads once, even if Google retries", async () => {
    const body = { lead_id: "L1", google_key: token, user_column_data: [{ column_id: "FULL_NAME", string_value: "G Buyer" }, { column_id: "PHONE_NUMBER", string_value: "9876500001" }] };
    for (let i = 0; i < 2; i++) expect((await fetch(`${base}/api/leads/google-ads`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status).toBe(200);
    const leads = await repo.all("leads");
    expect(leads).toHaveLength(1);
    expect(leads[0].duplicateCount).toBe(0);
    const src = await repo.get("leadSources", leads[0].sourceId!);
    expect(src?.name).toBe("Google Ads");
    expect((await fetch(`${base}/api/leads/google-ads`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, google_key: "wrong" }) })).status).toBe(401);
  });

  it("captures portal emails posted by Mailgun (urlencoded)", async () => {
    const form = new URLSearchParams({ sender: "leads@housing.com", subject: "Enquiry for Kondapur Greens", "body-plain": "Name: Meena\nPhone: 9700011111\nBudget: 85 L" });
    const res = await fetch(`${base}/api/leads/email?token=${token}`, { method: "POST", body: form });
    expect(res.status).toBe(201);
    const [lead] = await repo.all("leads");
    expect(lead.fullName).toBe("Meena");
    expect((await repo.get("leadSources", lead.sourceId!))?.name).toBe("Housing.com");
  });

  it("creates a named, ad-attributed lead from a click-to-WhatsApp message", async () => {
    await svc.recordInboundMessage("919700022222", "Hi, interested in 3 BHK in Kokapet around 2 cr", "wamid1", { profileName: "Rohit", adHeadline: "Kokapet towers" });
    const [lead] = await repo.all("leads");
    expect(lead.fullName).toBe("Rohit");
    expect(lead.utmCampaign).toBe("Kokapet towers");
    expect((await repo.get("leadSources", lead.sourceId!))?.name).toBe("Meta Ads");
    expect(lead.localityId).toBeTruthy();
    expect(Number(lead.maxBudget)).toBe(20_000_000);
  });
});
