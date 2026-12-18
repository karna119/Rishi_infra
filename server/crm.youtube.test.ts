import { beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import { classifyComment, findReel, makeReelCode, videoIdFromUrl } from "./crm/youtube";
import { registerCrmRoutes } from "./crm/http";
import { MemoryRepo, setRepo } from "./crm/repo";
import { ensureReferenceData } from "./crm/seed";
import * as svc from "./crm/service";

const reel = (code: string, propertyId: number | null = null) => ({ code, title: `Reel ${code}`, propertyId, videoUrl: null, videoId: null, active: true, createdAt: "" });

describe("reel helpers", () => {
  it("makes short unique codes and reads video ids", () => {
    expect(makeReelCode("Kokapet", [])).toBe("KOK01");
    expect(makeReelCode("Kokapet", ["KOK01", "KOK02"])).toBe("KOK03");
    expect(videoIdFromUrl("https://youtube.com/shorts/abcDEF12345?feature=share")).toBe("abcDEF12345");
    expect(videoIdFromUrl("https://youtu.be/abcDEF12345")).toBe("abcDEF12345");
  });
  it("finds a code typed anywhere, any case", () => {
    expect(findReel("hi saw kok01 on youtube!", [reel("KOK01")])?.code).toBe("KOK01");
    expect(findReel("KOK011", [reel("KOK01")])).toBeUndefined();
  });
  it("classifies comments", () => {
    expect(classifyComment("Interested, call me 98480 12345")).toEqual({ kind: "lead", phone: "98480 12345" });
    expect(classifyComment("What is the price of 3 bhk?")).toEqual({ kind: "reply" });
    expect(classifyComment("kitna rate hai")).toEqual({ kind: "reply" });
    expect(classifyComment("Nice video 🔥")).toEqual({ kind: "ignore" });
  });
});

describe("reel lead capture", () => {
  let repo: MemoryRepo;
  let propId = 0;
  beforeEach(async () => {
    repo = new MemoryRepo();
    setRepo(repo);
    svc.clock.now = () => new Date("2026-12-15T06:00:00Z");
    await ensureReferenceData(repo);
    const u = await repo.insert("users", { openId: "a", name: "A", role: "admin" });
    await repo.insert("salesProfiles", { userId: u.id, displayName: "Agent" });
    const kok = (await repo.all("localities")).find((l) => l.name === "Kokapet")!;
    propId = (await repo.insert("properties", { projectName: "Trilight", propertyType: "apartment", localityId: kok.id, minPrice: "15000000", maxPrice: "21000000", availableUnits: 3 })).id;
    await svc.saveSettings({ reels: [reel("KOK01", propId)], companyWhatsApp: "+91 90000 00000" });
  });

  it("turns a WhatsApp message with the reel code into an attributed lead with the project shortlisted", async () => {
    await svc.recordInboundMessage("919811122233", "Hi, I saw KOK01 on YouTube", "w1", { profileName: "Sunil" });
    const [lead] = await repo.all("leads");
    expect(lead).toMatchObject({ fullName: "Sunil", utmSource: "youtube", utmCampaign: "KOK01" });
    expect((await repo.get("leadSources", lead.sourceId!))?.name).toBe("YouTube");
    expect(lead.localityId).toBeTruthy();
    const m = await repo.all("leadPropertyMatches", { leadId: lead.id, propertyId: propId });
    expect(m[0]?.isShortlisted).toBe(true);
    // The welcome message names the reel's project.
    expect((await repo.all("outboundMessages", { leadId: lead.id }))[0].body).toContain("Trilight");
  });

  it("redirects /go/CODE to WhatsApp with the code pre-typed", async () => {
    const app = express();
    registerCrmRoutes(app);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await fetch(`${base}/go/kok01`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^https:\/\/wa\.me\/919000000000\?text=.*KOK01/);
    expect((await fetch(`${base}/go/NOPE`, { redirect: "manual" })).headers.get("location")).toBe("/yt");
    server.close();
  });
});
