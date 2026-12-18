import { useState } from "react";
import { Bot, ChevronRight, Play, Zap } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { ACTION_LABEL, TRIGGERS, TRIGGER_LABEL, STATUS_LABEL, type RuleAction, type RuleCondition, type Trigger } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useDesk, useRefreshCrm, type Out } from "@/lib/crm";
import { Field, Loading, PageHeader, fmtDateTime, inputCls, relative } from "@/components/crm/ui";

type Rule = Out["automation"]["rules"][number];
const TABS = ["Playbook", "Activity log", "Outbox", "Templates"] as const;

const OP: Record<string, string> = { eq: "is", neq: "is not", in: "is one of", nin: "is not one of", gte: "≥", lte: "≤", exists: "is set", contains: "contains" };
const FIELD: Record<string, string> = { "lead.score": "score", "lead.status": "stage", toStatus: "new stage", outcome: "visit outcome", overdueMinutes: "minutes overdue", idleDays: "days silent", "lead.nurtureStep": "nurture touches sent", hasUpcomingVisit: "has a visit booked" };

function describeValue(v: unknown): string {
  if (Array.isArray(v)) return v.map(describeValue).join(", ");
  if (typeof v === "string") return STATUS_LABEL[v as keyof typeof STATUS_LABEL] ?? v.replace(/_/g, " ");
  return String(v);
}
function describeCondition(c: RuleCondition) {
  return `${FIELD[c.field] ?? c.field} ${OP[c.op] ?? c.op}${c.op === "exists" ? "" : ` ${describeValue(c.value)}`}`;
}
function describeAction(a: RuleAction) {
  switch (a.type) {
    case "send_message": return `Send “${a.templateKey.replace(/_/g, " ")}”`;
    case "create_task": return `Task “${a.title}” due in ${a.dueInMinutes >= 1440 ? `${a.dueInMinutes / 1440}d` : a.dueInMinutes >= 60 ? `${a.dueInMinutes / 60}h` : `${a.dueInMinutes}m`}${a.businessHours ? " (working hours)" : ""}`;
    case "notify": return `Notify ${a.target}: ${a.title}`;
    case "set_status": return `Move to ${STATUS_LABEL[a.status]}`;
    case "escalate": return a.reassign ? "Alert managers + reassign to next agent" : "Alert managers";
    case "add_tag": return `Tag “${a.tag}”`;
    default: return ACTION_LABEL[a.type];
  }
}

export default function Automations() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Playbook");
  const me = trpc.crm.me.useQuery();
  const refresh = useRefreshCrm();
  const sweep = trpc.crm.automation.runSweep.useMutation({
    onSuccess: (s) => { refresh(); toast.success(`Sweep done: ${s.slaBreaches} SLA escalations, ${s.overdueTasks} overdue nudges, ${s.visitReminders} visit reminders, ${s.quietLeads} quiet leads, ${s.messagesSent} queued messages sent`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div>
      <PageHeader
        eyebrow="Autopilot"
        title="Automation playbook"
        subtitle="Event rules fire the moment something happens (new lead, stage change, visit booked, buyer replies). Time rules run on a sweep every few minutes (SLA misses, overdue follow-ups, visit reminders, quiet leads, nurture drip, morning digest)."
        actions={me.data?.isAdmin && <button onClick={() => sweep.mutate()} disabled={sweep.isPending} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#243b35] px-3.5 text-[12px] font-bold text-white"><Play size={14} /> {sweep.isPending ? "Running…" : "Run sweep now"}</button>}
      />
      <div className="mb-5 flex gap-1">{TABS.map((t) => <button key={t} className="tab-btn" data-active={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
      {tab === "Playbook" && <Playbook isAdmin={!!me.data?.isAdmin} />}
      {tab === "Activity log" && <RunLog />}
      {tab === "Outbox" && <Outbox />}
      {tab === "Templates" && <Templates isAdmin={!!me.data?.isAdmin} />}
    </div>
  );
}

function Playbook({ isAdmin }: { isAdmin: boolean }) {
  const q = trpc.crm.automation.rules.useQuery();
  const refresh = useRefreshCrm();
  const toggle = trpc.crm.automation.toggleRule.useMutation({ onSuccess: refresh });
  const [editing, setEditing] = useState<Rule | null>(null);
  if (!q.data) return <Loading />;
  const groups = TRIGGERS.map((t) => ({ trigger: t, rules: q.data.filter((r) => r.trigger === t) })).filter((g) => g.rules.length);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.trigger}>
          <div className="mb-2 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[.12em] text-[#4b775b]"><Zap size={13} /> When: {TRIGGER_LABEL[g.trigger as Trigger]}</div>
          <div className="panel divide-y divide-[#f0eee8]">
            {g.rules.map((r) => (
              <div key={r.id} className={`flex flex-wrap items-start gap-4 px-5 py-4 ${r.isActive ? "" : "opacity-55"}`}>
                <Switch checked={r.isActive} disabled={!isAdmin} onCheckedChange={(v) => toggle.mutate({ id: r.id, isActive: v })} className="mt-0.5 data-[state=checked]:bg-[#2c7650]" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-bold text-[#253531]">{r.name}</span>
                    {isAdmin && <button onClick={() => setEditing(r)} className="text-[11px] font-bold text-[#e4512a]">Edit</button>}
                  </div>
                  {r.description && <div className="mt-0.5 text-[12px] text-[#6c7872]">{r.description}</div>}
                  {(r.conditions as RuleCondition[]).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(r.conditions as RuleCondition[]).map((c, i) => <span key={i} className="chip bg-[#f4eddf] text-[#80633a]">if {describeCondition(c)}</span>)}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {(r.actions as RuleAction[]).map((a, i) => (
                      <span key={i} className="flex items-center gap-1.5">
                        {i > 0 && <ChevronRight size={11} className="text-[#c0c4bd]" />}
                        <span className="chip bg-[#e7eee8] text-[#2d5941]">{describeAction(a)}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="w-[120px] text-right text-[11px] text-[#8a958e]">
                  <div className="mono text-[13px] font-bold text-[#253531]">{r.runCount}</div>
                  runs{r.lastRunAt ? ` · ${relative(r.lastRunAt)}` : ""}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <RuleDialog rule={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function RuleDialog({ rule, onClose }: { rule: Rule | null; onClose: () => void }) {
  const refresh = useRefreshCrm();
  const save = trpc.crm.automation.updateRule.useMutation({ onSuccess: () => { refresh(); onClose(); toast.success("Rule saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <Dialog open={!!rule} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-[#fbfaf6] sm:max-w-[640px]">
        <DialogTitle className="font-serif text-[22px] font-semibold">Edit rule</DialogTitle>
        {rule && (
          <form
            key={rule.id}
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                save.mutate({ id: rule.id, name: String(f.get("name")), conditions: JSON.parse(String(f.get("conditions"))), actions: JSON.parse(String(f.get("actions"))) });
              } catch {
                toast.error("Conditions and actions must be valid JSON");
              }
            }}
          >
            <Field label="Name"><input name="name" defaultValue={rule.name} className={inputCls} /></Field>
            <Field label="Conditions (all must match)" hint='Fields: lead.score, lead.status, toStatus, outcome, idleDays, overdueMinutes… Ops: eq, neq, in, nin, gte, lte, exists, contains'>
              <textarea name="conditions" rows={5} defaultValue={JSON.stringify(rule.conditions, null, 2)} className={`${inputCls} mono !text-[11px]`} />
            </Field>
            <Field label="Actions (run in order)" hint="Types: assign, rescore, match_properties, send_message, create_task, notify, set_status, set_next_action, escalate, add_tag, advance_nurture">
              <textarea name="actions" rows={10} defaultValue={JSON.stringify(rule.actions, null, 2)} className={`${inputCls} mono !text-[11px]`} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#dedbd3] bg-white px-4 text-[12px]">Cancel</button>
              <button className="h-9 rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white">Save rule</button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RunLog() {
  const q = trpc.crm.automation.runs.useQuery({ limit: 200 });
  const { openLead } = useDesk();
  if (!q.data) return <Loading />;
  return (
    <div className="panel divide-y divide-[#f0eee8]">
      {q.data.map((r) => (
        <button key={r.id} onClick={() => r.leadId && openLead(r.leadId)} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-[#fcfbf7]">
          <div className={`mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-lg ${r.status === "failed" ? "bg-[#fae8e1] text-[#9e402f]" : "bg-[#e7eee8] text-[#2d5941]"}`}><Bot size={14} /></div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold text-[#2a3934]">{r.ruleName}{r.leadName && <span className="font-normal text-[#6c7872]"> · {r.leadName}</span>}</div>
            <div className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#7a8680]">{r.detail}</div>
          </div>
          <div className="w-[110px] flex-none text-right text-[10.5px] text-[#a2a9a4]">{fmtDateTime(r.createdAt)}</div>
        </button>
      ))}
    </div>
  );
}

function Outbox() {
  const q = trpc.crm.automation.outbox.useQuery({ limit: 200 });
  const me = trpc.crm.me.useQuery();
  const { openLead } = useDesk();
  if (!q.data) return <Loading />;
  const p = me.data?.providers;
  return (
    <div>
      {p && (!p.whatsapp || !p.email) && (
        <div className="mb-4 rounded-xl border border-[#eee2cc] bg-[#f4eddf] px-4 py-3 text-[12px] text-[#80633a]">
          {!p.whatsapp && "WhatsApp Cloud API is not connected"}{!p.whatsapp && !p.email && " and "}{!p.email && "email (Resend) is not connected"} — those messages are marked <strong>simulated</strong> so you can see exactly what would be sent. Add the keys in your environment to go live (see Settings).
        </div>
      )}
      <div className="panel divide-y divide-[#f0eee8]">
        {q.data.map((m) => (
          <button key={m.id} onClick={() => openLead(m.leadId)} className="flex w-full items-start gap-4 px-5 py-3 text-left hover:bg-[#fcfbf7]">
            <span className={`chip mt-0.5 w-[76px] justify-center ${m.status === "sent" ? "bg-[#dff3e8] text-[#24724e]" : m.status === "failed" ? "bg-[#fae8e1] text-[#9e402f]" : m.status === "queued" ? "bg-[#f9f1df] text-[#9a681e]" : "bg-[#eef2f5] text-[#54636c]"}`}>{m.status}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-bold text-[#2a3934]">{m.leadName} <span className="font-normal capitalize text-[#8a958e]">· {m.channel} · {m.triggeredBy?.replace("rule:", "auto: ").replace("manual:", "by ").replace(/_/g, " ")}</span></div>
              <div className="line-clamp-2 text-[11.5px] text-[#7a8680]">{m.body}</div>
              {m.error && <div className="text-[11px] text-[#b34d39]">{m.error}</div>}
            </div>
            <div className="w-[110px] flex-none text-right text-[10.5px] text-[#a2a9a4]">{m.status === "queued" ? `due ${fmtDateTime(m.scheduledFor)}` : fmtDateTime(m.sentAt ?? m.createdAt)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

function Templates({ isAdmin }: { isAdmin: boolean }) {
  const q = trpc.crm.automation.templates.useQuery();
  const refresh = useRefreshCrm();
  const save = trpc.crm.automation.updateTemplate.useMutation({ onSuccess: () => { refresh(); toast.success("Template saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!q.data) return <Loading />;
  return (
    <div>
      <p className="mb-4 text-[12px] text-[#6c7872]">
        Placeholders: <span className="mono">{"{{firstName}} {{name}} {{agentName}} {{agentPhone}} {{companyName}} {{locality}} {{localityPhrase}} {{budget}} {{requirement}} {{matches}} {{projectName}} {{visitTime}} {{meetingPoint}}"}</span>.
        For WhatsApp messages outside the 24-hour window, set the approved Meta template name and the placeholder order it expects.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data.map((t) => (
          <form
            key={t.id}
            className="panel p-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const params = String(f.get("params") || "").split(",").map((s) => s.trim()).filter(Boolean);
              save.mutate({ id: t.id, body: String(f.get("body")), subject: String(f.get("subject") || "") || null, providerTemplate: String(f.get("providerTemplate") || "") || null, providerParams: params.length ? params : null, isActive: f.get("active") === "on" });
            }}
          >
            <div className="mb-2 flex items-center justify-between">
              <div><div className="text-[13px] font-bold">{t.name}</div><div className="mono text-[10.5px] text-[#9aa19c]">{t.templateKey} · {t.channel}</div></div>
              <label className="flex items-center gap-1.5 text-[11px] text-[#6c7872]"><input type="checkbox" name="active" defaultChecked={t.isActive} disabled={!isAdmin} className="accent-[#2c7650]" /> Active</label>
            </div>
            {t.channel === "email" && <input name="subject" defaultValue={t.subject ?? ""} disabled={!isAdmin} className={`${inputCls} mb-2`} placeholder="Subject" />}
            <textarea name="body" rows={6} defaultValue={t.body} disabled={!isAdmin} className={`${inputCls} !text-[11.5px] leading-relaxed`} />
            {t.channel === "whatsapp" && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input name="providerTemplate" defaultValue={t.providerTemplate ?? ""} disabled={!isAdmin} placeholder="Meta template name (optional)" className={inputCls} />
                <input name="params" defaultValue={(t.providerParams ?? []).join(", ")} disabled={!isAdmin} placeholder="Params: firstName, agentName" className={inputCls} />
              </div>
            )}
            {isAdmin && <div className="mt-3 flex justify-end"><button className="h-8 rounded-lg bg-[#243b35] px-4 text-[11.5px] font-bold text-white">Save</button></div>}
          </form>
        ))}
      </div>
    </div>
  );
}
