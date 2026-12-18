import { Check, Copy, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { errorMessage, useRefreshCrm } from "@/lib/crm";
import { Field, Loading, PageHeader, inputCls } from "@/components/crm/ui";

function Copyable({ value, mono = true }: { value: string; mono?: boolean }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-[#e1e2dc] bg-[#fbfaf6] px-3 py-2">
      <code className={`${mono ? "mono" : ""} min-w-0 flex-1 whitespace-pre-wrap break-all text-[11px] text-[#36433d]`}>{value}</code>
      <button type="button" onClick={() => { navigator.clipboard.writeText(value); toast.success("Copied"); }} className="text-[#8a958e] hover:text-[#e4512a]"><Copy size={14} /></button>
    </div>
  );
}

function Status({ ok, label, env }: { ok: boolean; label: string; env: string }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full ${ok ? "bg-[#dff3e8] text-[#24724e]" : "bg-[#f1efeb] text-[#a2a9a4]"}`}>{ok ? <Check size={12} /> : <X size={12} />}</span>
      <div className="min-w-0">
        <div className="text-[12.5px] font-bold">{label} <span className={`ml-1 text-[11px] font-semibold ${ok ? "text-[#24724e]" : "text-[#9a681e]"}`}>{ok ? "live" : "simulated"}</span></div>
        <div className="mono text-[10.5px] text-[#8a958e]">{env}</div>
      </div>
    </div>
  );
}

export default function Settings() {
  const q = trpc.crm.settings.get.useQuery();
  const me = trpc.crm.me.useQuery();
  const refresh = useRefreshCrm();
  const save = trpc.crm.settings.update.useMutation({ onSuccess: () => { refresh(); toast.success("Settings saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  const rotate = trpc.crm.settings.rotateWebhookToken.useMutation({ onSuccess: () => { refresh(); toast.success("New token issued — update your integrations"); } });
  if (!q.data) return <Loading />;
  const s = q.data;
  const origin = window.location.origin;
  const hook = `${origin}/api/leads/inbound`;
  const admin = !!me.data?.isAdmin;
  const curl = `curl -X POST "${hook}?source=99acres" \\
  -H "Content-Type: application/json" \\
  -H "x-webhook-token: ${s.webhookToken || "<admin only>"}" \\
  -d '{"name":"Ravi Kumar","mobile":"9876543210","location":"Kondapur","budget":"90 L","bhk":"3 BHK","message":"Ready to move"}'`;

  return (
    <div>
      <PageHeader eyebrow="Settings" title="Workspace & integrations" subtitle="Response targets, working hours and every way leads can flow in automatically." />
      <div className="grid gap-5 xl:grid-cols-2">
        <form
          className="panel space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const g = (k: string) => String(f.get(k));
            save.mutate({ companyName: g("companyName"), companyPhone: g("companyPhone"), slaMinutes: Number(g("sla")), workingHours: { start: g("ws"), end: g("we") }, messagingHours: { start: g("ms"), end: g("me") }, digestHour: Number(g("digest")) });
          }}
        >
          <h2 className="font-serif text-[19px] font-semibold">Desk rules</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company name (in messages)"><input name="companyName" defaultValue={s.companyName} disabled={!admin} className={inputCls} /></Field>
            <Field label="Company phone"><input name="companyPhone" defaultValue={s.companyPhone} disabled={!admin} className={inputCls} /></Field>
            <Field label="First-response SLA (minutes)" hint="Working minutes before escalation"><input name="sla" type="number" min={5} defaultValue={s.slaMinutes} disabled={!admin} className={inputCls} /></Field>
            <Field label="Morning digest at (IST hour)"><input name="digest" type="number" min={0} max={23} defaultValue={s.digestHour} disabled={!admin} className={inputCls} /></Field>
            <Field label="Working hours from"><input name="ws" type="time" defaultValue={s.workingHours.start} disabled={!admin} className={inputCls} /></Field>
            <Field label="Working hours to"><input name="we" type="time" defaultValue={s.workingHours.end} disabled={!admin} className={inputCls} /></Field>
            <Field label="Auto-messages from" hint="Automated buyer messages outside this window wait until morning"><input name="ms" type="time" defaultValue={s.messagingHours.start} disabled={!admin} className={inputCls} /></Field>
            <Field label="Auto-messages until"><input name="me" type="time" defaultValue={s.messagingHours.end} disabled={!admin} className={inputCls} /></Field>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[#8a958e]">Automation sweep runs every {s.sweepIntervalMin} min.</span>
            {admin && <button className="h-9 rounded-lg bg-[#243b35] px-5 text-[12px] font-bold text-white">Save</button>}
          </div>
        </form>

        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Messaging channels</h2>
          <p className="text-[11.5px] text-[#8a958e]">Set these environment variables on the server to send for real. Until then, messages are rendered and logged as simulated.</p>
          <div className="mt-2 divide-y divide-[#f0eee8]">
            <Status ok={s.providers.whatsapp} label="WhatsApp Cloud API" env="WHATSAPP_ACCESS_TOKEN · WHATSAPP_PHONE_NUMBER_ID" />
            <Status ok={s.whatsappVerifyConfigured} label="WhatsApp replies webhook" env={`WHATSAPP_VERIFY_TOKEN (+ WHATSAPP_APP_SECRET) → ${origin}/api/whatsapp/webhook`} />
            <Status ok={s.providers.email} label="Email (Resend)" env="RESEND_API_KEY · EMAIL_FROM" />
            <Status ok={s.providers.sms} label="SMS gateway" env="SMS_WEBHOOK_URL (· SMS_WEBHOOK_TOKEN)" />
          </div>
        </section>

        <section className="panel space-y-4 p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-[19px] font-semibold">Lead sources — connect once, leads flow in by themselves</h2>
              <p className="text-[11.5px] text-[#8a958e]">Every channel below feeds the same autopilot: de-duplicate, route, match, welcome message, first-call task.</p>
            </div>
            {admin && <button onClick={() => confirm("Issue a new token? Existing integrations will stop until updated.") && rotate.mutate()} className="flex items-center gap-1 text-[11.5px] font-bold text-[#e4512a]"><RefreshCw size={12} /> Rotate token</button>}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {[
              { n: "Facebook & Instagram lead ads", ok: s.metaLeads, env: "META_VERIFY_TOKEN · META_PAGE_ACCESS_TOKEN · META_APP_SECRET", how: "Meta App → Webhooks → Page → subscribe to “leadgen”. Instant forms land here with the ad and campaign name.", url: `${origin}/api/leads/meta` },
              { n: "Google Ads lead forms", ok: true, env: s.googleAdsKey ? "GOOGLE_ADS_WEBHOOK_KEY set" : "Key = webhook token (or set GOOGLE_ADS_WEBHOOK_KEY)", how: "Google Ads → Assets → Lead form → Lead delivery → Webhook. Paste the URL and key, then “Send test data”.", url: `${origin}/api/leads/google-ads`, key: s.googleAdsKey ? undefined : s.webhookToken },
              { n: "Portal emails — 99acres, MagicBricks, Housing.com, NoBroker, Square Yards", ok: true, env: "Inbound email service (Mailgun route, SendGrid Inbound Parse, Cloudflare Email Worker)", how: "Create an address like leads@yourdomain.in that POSTs to this URL, then auto-forward the portals' lead-alert emails to it from Gmail/Outlook.", url: `${origin}/api/leads/email?token=${s.webhookToken || "<admin only>"}` },
              { n: "Click-to-WhatsApp ads & organic WhatsApp", ok: s.whatsappVerifyConfigured, env: "WHATSAPP_VERIFY_TOKEN · WHATSAPP_ACCESS_TOKEN · WHATSAPP_PHONE_NUMBER_ID", how: "First message from a new number creates the lead with their WhatsApp name; ad clicks are tagged with the ad headline.", url: `${origin}/api/whatsapp/webhook` },
              { n: "Website, QR codes & ad landing pages", ok: true, env: "Nothing to configure", how: "Share or embed the hosted form. Add utm_source / utm_campaign to see which board, ad or post brought the buyer.", url: `${origin}/enquire?utm_source=site_board&utm_campaign=kokapet` },
              { n: "Anything else (Zapier, Make, CRM exports, IVR/call tracking)", ok: true, env: "Header x-webhook-token", how: "POST JSON with any common field names; batches of up to 500.", url: hook },
            ].map((c) => (
              <div key={c.n} className="rounded-xl border border-[#ebe8e0] bg-[#fdfcf9] p-3.5">
                <div className="flex items-start gap-2">
                  <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full ${c.ok ? "bg-[#dff3e8] text-[#24724e]" : "bg-[#f1efeb] text-[#a2a9a4]"}`}>{c.ok ? <Check size={12} /> : <X size={12} />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-bold">{c.n}</div>
                    <div className="mt-0.5 text-[11.5px] text-[#6c7872]">{c.how}</div>
                    <div className="mono mt-1 text-[10.5px] text-[#9aa19c]">{c.env}</div>
                    <div className="mt-2 space-y-1.5"><Copyable value={c.url} />{c.key && <Copyable value={`Key: ${c.key}`} />}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-[#dfe6dc] bg-[#f1f6f1] p-3.5 text-[11.5px] text-[#2f4a3b]">
            <strong>Referrals run themselves:</strong> when a deal is marked Won, the buyer gets a thank-you with a personal link. Anyone who enquires through it is tagged Referral and the original agent is told. Set the public address below so the link works.
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ publicUrl: String(new FormData(e.currentTarget).get("publicUrl") || "") }); }}>
              <input name="publicUrl" defaultValue={s.publicUrl} placeholder="https://leads.yourdomain.in" disabled={!admin} className={`${inputCls} flex-1`} />
              {admin && <button className="h-[38px] rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Save</button>}
            </form>
          </div>
          <details className="text-[11.5px] text-[#6c7872]">
            <summary className="cursor-pointer font-bold text-[#3b4a44]">Test the universal webhook with curl</summary>
            <div className="mt-2"><Copyable value={curl} /></div>
          </details>
        </section>
      </div>
    </div>
  );
}
