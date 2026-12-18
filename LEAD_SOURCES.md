# Getting leads — and making them arrive by themselves

The system can't create demand, but once a channel is connected every enquiry lands in the CRM
within seconds, gets an owner, a WhatsApp reply and a call task — with no copy-pasting.
Settings → *Lead sources* shows each URL and whether it's connected.

## Channels, roughly in order of return for a Hyderabad desk

| Channel | Why it works | Connect it | Automated? |
|---|---|---|---|
| **Past buyers & referrals** | Highest-converting leads, free | Set *Public URL* in Settings. Every Won deal sends the buyer a personal referral link | Fully |
| **Click-to-WhatsApp ads** (Meta) | Buyers in India prefer WhatsApp to forms; you start a conversation, not a cold call | WhatsApp Cloud API webhook → `/api/whatsapp/webhook` | Fully: name from WhatsApp profile, tagged with the ad headline, locality & budget read from the first message |
| **Facebook / Instagram lead ads** | Cheap volume for launches; good for Kokapet / FD / Tellapur new projects | Meta app webhook (`leadgen`) → `/api/leads/meta` + Page token with `leads_retrieval` | Fully, with campaign name. Ask a qualifying question (budget, BHK, when) to cut junk |
| **Google Search ads + lead forms** | High intent ("3 BHK Gachibowli ready to move") | Lead form → Webhook → `/api/leads/google-ads`, key = token | Fully |
| **Portals** — 99acres, MagicBricks, Housing.com, NoBroker, Square Yards | Buyers already searching | Forward their lead-alert emails to an inbound-email address that posts to `/api/leads/email?token=…`; some portals also offer CRM push to `/api/leads/inbound` | Fully once forwarding is on |
| **Your website, site boards, brochures, QR codes** | Free, compounding | `/enquire?utm_source=…&utm_campaign=…` link or iframe | Fully, source tracked per board / post |
| **Channel partners, IVR / call tracking, Zapier / Make** | Covers everything else | `POST /api/leads/inbound` with `x-webhook-token` | Fully |
| **Walk-ins, events, phone calls** | — | Add lead button (mobile friendly) | Routing and follow-up automated; entry is manual |

### Setup notes

* **Inbound email**: any service that turns an email into an HTTP POST works — Mailgun Routes,
  SendGrid Inbound Parse, a Cloudflare Email Worker, or Zapier Email Parser. Create e.g.
  `leads@yourdomain.in`, then add a Gmail/Outlook filter that auto-forwards mail from the portals
  to it. Emails without a phone or email (newsletters, invoices) are ignored.
* **Meta**: needs a Meta developer app on your business account, the Page subscribed to `leadgen`,
  `META_VERIFY_TOKEN`, `META_PAGE_ACCESS_TOKEN` (long-lived, with `leads_retrieval`) and
  `META_APP_SECRET` for signature checks.
* **Google Ads**: the key you type in Google Ads must equal `GOOGLE_ADS_WEBHOOK_KEY` (or the
  workspace webhook token). "Send test data" creates a `[Test]` lead you can delete.
* Webhook retries from Google and Meta are recognised by their lead ID and never double-count.

## What not to automate

Buying phone-number databases, scraping portal listings, or blasting WhatsApp messages to people
who never enquired. In India this runs into the DPDP Act's consent requirement and TRAI's
commercial-communication (DND) rules, and WhatsApp bans numbers that get reported. Every channel
above is inbound — the buyer contacted you — so consent is recorded on the lead, and `STOP`
replies opt them out automatically.

## Measure, then spend

Reports → *Source quality* shows leads, site visits, wins, conversion and average score per
source; UTM tags break it down per campaign, board or post. Move budget toward the sources that
produce site visits, not just leads.
