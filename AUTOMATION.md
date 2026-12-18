# How the automation works

Every lead change goes through `server/crm/service.ts`, so the same rules fire whether a lead
comes from the webhook, the enquiry form, a CSV import, WhatsApp, or a person typing it in.

## 1. Capture (no typing needed)

| Channel | Endpoint / place | Notes |
|---|---|---|
| Universal webhook | `POST /api/leads/inbound?source=<name>` with header `x-webhook-token` | Portals (via email parser/CRM push), Zapier/Make, Meta & Google lead forms, your website. Recognises common field names (`name`, `full_name`, `mobile`, `phone_number`, `location`, `budget`, `bhk`, `project`, `message`, `utm_*`, Facebook `field_data`). Up to 500 per call. |
| Hosted form | `/enquire` (and `/enquire?embed=1` for an iframe) | Rate-limited, honeypot field, keeps UTM tags. |
| WhatsApp | `GET/POST /api/whatsapp/webhook` | Unknown numbers become leads; replies are logged; `STOP` opts out. |
| CSV | Leads → Import CSV | Same mapping and de-duplication. |

On capture the system normalises the phone (+91…), parses budgets written like `80-95 L` or
`1.2 Cr`, resolves misspelt localities and aliases (`gachibowly`, `hitec city`, `kphb`), guesses
BHK / type / timeline from free text, and **merges repeat enquiries** by phone or email instead of
creating duplicates.

## 2. Event rules (fire instantly)

| When | What happens |
|---|---|
| New lead | Route by locality rule → capacity → least-loaded; match inventory; score; WhatsApp + email welcome with top 3 matching projects; 15-min first-call task; notify owner. Score ≥ 75 also alerts admins. |
| Repeat enquiry | Re-score, "welcome back" message, call-back task, owner alert; reopens nurture/lost leads. |
| Stage → Qualified | Re-match, send shortlist, "book a site visit" task. |
| Visit booked | WhatsApp confirmation; moves early-stage leads to Site visit. |
| Visit completed | Interested → Negotiation + cost-sheet task in 4 working hours. Undecided → follow-up tomorrow. Not interested → re-match and pitch alternatives. |
| No-show | "Shall we rebook?" message + call task. |
| Won | Congratulations + referral ask; admins notified. |
| Buyer replies on WhatsApp | Urgent reply task, owner alert, score bump. |
| Logging a call | First connected call moves New → Contacted and stops the SLA clock. |

## 3. Time rules (sweep every 5 minutes)

* **First-response SLA** (default 30 working minutes): alert admins and reassign to the next agent.
* **Overdue follow-ups**: nudge owner at 1h, escalate to admins at 24h.
* **Visit reminders**: buyer + agent, 24h before.
* **Quiet leads**: 5 days silent → fresh options + call task; 21 days → Nurture.
* **Nurture drip**: market update every 14 days, 4 touches, stops when they reply.
* **Morning digest** per agent; **quiet hours**: automated messages outside 09:00–21:00 IST wait until morning.

Every rule run is logged with what it did (Automations → Activity log, and per lead). Rules can be
paused or edited (conditions/actions JSON) in the UI; each sweep event fires once per lead thanks to dedupe keys.

The sweep runs in-process (`AUTOMATION_SWEEP_INTERVAL_MS`, default 300000; `0` disables). On
serverless hosts, call `POST /api/scheduled/automation-sweep` with `x-automation-secret`.

## 4. Always a next action

Each open lead's `nextAction` / `nextFollowUpAt` follows its earliest open task. If nothing is
open, a "Follow up" task is created automatically (and replaced as soon as a specific task exists).
Stale qualification tasks close when the lead moves forward; tasks are cancelled on Won/Lost/Nurture.
