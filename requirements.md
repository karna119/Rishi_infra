# Requirements

## Product
Hyderabad Realty Leads is a lead management workspace for brokers, channel partners, and builder sales teams in Hyderabad.

## MVP capabilities
- Dashboard with KPIs, pipeline stages, lead list, and follow-up visibility.
- Lead records with contact details, source, locality preference, budget in INR, property preference, timeline, owner, and next action.
- Hyderabad locality filters covering Gachibowli, Kondapur, Madhapur, Kokapet, Hitech City, Banjara Hills, and Secunderabad.
- Property inventory matching with project, type, configuration, price, availability, and locality.
- Site-visit scheduling and outcome tracking.
- Lead assignment and clear next-action ownership.
- Interactive UI suitable for first-run demo with realistic sample data.

## Product rules
- Indian currency is displayed in INR with concise lakh/crore formatting.
- Every visible lead has a status, owner, and next action.
- Default view prioritizes urgent follow-ups and high-intent leads.
- Desktop dashboard adapts to mobile without losing core actions.

## Automation (delivered)
- Capture from webhook, hosted form, WhatsApp and CSV, with de-duplication and locality/budget parsing.
- Locality + capacity routing, SLA escalation, inventory matching, lead scoring.
- Rule-based playbook for every stage, visit reminders, overdue escalation, quiet-lead re-engagement, nurture drip, daily digest.
- WhatsApp Cloud API, Resend email and SMS gateway providers (simulated until keys are set), quiet hours, opt-out.
- Persisted CRUD on MySQL via Drizzle, with an in-memory demo store when no database is configured.

## Next ideas
- Two-way WhatsApp inbox UI; call recording via telephony provider; maps view; per-project brochures.
