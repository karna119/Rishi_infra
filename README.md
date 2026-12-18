# Hyderabad Realty Leads

An automated lead management system for Hyderabad brokers, channel partners and builder sales teams.
Leads arrive from portals, ads, the website, WhatsApp or CSV; the system de-duplicates, routes,
matches inventory, scores, messages the buyer, creates the agent's tasks, chases SLAs and
follow-ups, reminds about visits, and nurtures quiet buyers — see **AUTOMATION.md**. Where leads come from and how to connect each channel: **LEAD_SOURCES.md**.

## Run it

```bash
pnpm install
pnpm dev            # http://localhost:3000 — no database needed: runs a seeded demo desk
```

Without `DATABASE_URL` the app uses an in-memory store saved to `.data/crm-demo.json`, seeded with
5 agents, 14 projects and 22 leads, and you act as the admin. Delete that file to reseed.

For production set `DATABASE_URL`, then `pnpm db:migrate` (migration `0001_crm_automation`) and
`pnpm build && pnpm start`. The first signed-in user becomes admin; agents added under
Team & routing link to their profile on first login by email. Copy `.env.example` for the
WhatsApp / email / SMS keys — until they are set, messages are rendered and logged as *simulated*.

`pnpm build:demo` builds a server-free version into `dist-demo/`: the same router, automation engine and demo data run inside the browser (data resets on reload). Useful for showing the product without hosting.

## Map

* `server/crm/engine.ts` — pure logic: phone/budget/locality parsing, scoring, matching, routing, IST working hours, rule conditions.
* `server/crm/service.ts` — every state change + the rule runner + the sweep.
* `server/crm/defaults.ts` — localities & aliases, sources, message templates, the default playbook.
* `server/crm/sources.ts` — Meta Lead Ads, Google Ads lead forms, portal-email parsing.
* `server/crm/router.ts` — tRPC API (`crm.*`); `server/crm/http.ts` — webhooks, sweep endpoint, scheduler.
* `client/src/pages/*` — Overview, Leads, Pipeline, Follow-ups, Site visits, Inventory, Automations, Team & routing, Reports, Settings, public `/enquire`.
* `server/crm.automation.test.ts` — engine and end-to-end playbook tests.

## Template notes

- `pnpm dev`: development server; honors `PORT` (default 3000).
- `pnpm build` / `pnpm start`: build and serve `dist/index.js` and `dist/public/`.
- `pnpm db:migrate`: apply checked-in migrations. `pnpm db:push`: generate and apply new schema changes.
- `pnpm check` / `pnpm test`: types and application tests.

Start with the Webdev skill's default-template guide. Platform login, storage, payments and service contracts live in its shared references; read the relevant capability before extending its helper.

`server/_core/publicConfig.ts` exposes only named public runtime values. Private keys stay server-side. The platform serves managed `/manus-storage/` assets; the application does not register a second proxy.

Platform configuration is readable and editable through `webdev.config`. Default settings are initial values, not enforced constraints. The agent may modify the files, commands and configuration or follow the flexible guide for another stack.
