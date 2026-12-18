import { useEffect, useState } from "react";
import {
  Bot, CalendarPlus, Check, Clock, ExternalLink, Mail, MessageCircle, NotebookPen, Phone, PhoneCall, RefreshCw, Send, Star, X,
} from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { LEAD_STATUSES, LEAD_TYPES, PROPERTY_TYPES, STATUS_LABEL, TIMELINES, TIMELINE_LABEL, formatBudgetRange, formatINR } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useRefreshCrm, type LeadDetail } from "@/lib/crm";
import { Avatar, Field, Loading, StatusBadge, TempBadge, dueLabel, fmtDateTime, fromLocalInput, inputCls, relative, selectCls, toLocalInput } from "./ui";

type Panel = null | "call" | "message" | "visit" | "note" | "lost";
const TABS = ["Timeline", "Tasks", "Matches", "Profile", "Automation"] as const;

export default function LeadDrawer({ leadId, onClose }: { leadId: number | null; onClose: () => void }) {
  const open = leadId !== null;
  const q = trpc.crm.leads.get.useQuery({ id: leadId ?? 0 }, { enabled: open });
  const [tab, setTab] = useState<(typeof TABS)[number]>("Timeline");
  const [panel, setPanel] = useState<Panel>(null);
  useEffect(() => { setPanel(null); setTab("Timeline"); }, [leadId]);

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-[#fbfaf6] p-0 sm:max-w-[760px] [&>button]:hidden">
        <SheetTitle className="sr-only">Lead details</SheetTitle>
        {!q.data ? (
          q.error ? <div className="p-8 text-[13px] text-[#b34d39]">{q.error.message}</div> : <Loading label="Opening lead" />
        ) : (
          <DrawerBody data={q.data} tab={tab} setTab={setTab} panel={panel} setPanel={setPanel} onClose={onClose} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ data, tab, setTab, panel, setPanel, onClose }: { data: LeadDetail; tab: (typeof TABS)[number]; setTab: (t: (typeof TABS)[number]) => void; panel: Panel; setPanel: (p: Panel) => void; onClose: () => void }) {
  const { lead } = data;
  const refresh = useRefreshCrm();
  const me = trpc.crm.me.useQuery();
  const lookups = trpc.crm.lookups.useQuery();
  const onErr = (e: unknown) => toast.error(errorMessage(e));
  const setStatus = trpc.crm.leads.setStatus.useMutation({ onSuccess: () => { refresh(); toast.success("Stage updated — follow-on automations ran"); }, onError: onErr });
  const assign = trpc.crm.leads.assign.useMutation({ onSuccess: (l) => { refresh(); toast.success(`Owner: ${lookups.data?.profiles.find((p) => p.id === l.assignedTo)?.name ?? "updated"}`); }, onError: onErr });
  const complete = trpc.crm.tasks.complete.useMutation({ onSuccess: () => { refresh(); toast.success("Done — next action updated"); }, onError: onErr });
  const snooze = trpc.crm.tasks.snooze.useMutation({ onSuccess: () => { refresh(); toast("Snoozed"); }, onError: onErr });
  const nextTask = data.tasks.find((t) => t.status === "open");
  const closed = lead.status === "won" || lead.status === "lost";
  const wa = lead.normalizedPhone ? `https://wa.me/${lead.normalizedPhone.replace(/\D/g, "")}` : null;

  return (
    <div>
      {/* Header */}
      <div className={`border-b border-[#ebe8e0] bg-white px-6 pb-5 pt-6 ${lead.temperature === "hot" ? "hot-rail" : ""}`}>
        <div className="flex items-start gap-4">
          <Avatar name={lead.fullName} size={48} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-[24px] font-semibold leading-tight">{lead.fullName}</h2>
              <TempBadge temperature={lead.temperature} score={lead.score} />
              {lead.duplicateCount > 0 && <span className="chip bg-[#f4eddf] text-[#80633a]">Enquired {lead.duplicateCount + 1}×</span>}
              {!lead.consentToContact && <span className="chip bg-[#f1efeb] text-[#8a8379]">Opted out</span>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6c7872]">
              <span className="mono text-[11px] text-[#9aa19c]">{lead.publicId}</span>
              <a href={`tel:${lead.normalizedPhone}`} className="flex items-center gap-1 hover:text-[#e4512a]"><Phone size={12} /> {lead.phone}</a>
              {lead.email && <a href={`mailto:${lead.email}`} className="flex items-center gap-1 hover:text-[#e4512a]"><Mail size={12} /> {lead.email}</a>}
              {wa && <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[#2c7650] hover:underline"><MessageCircle size={12} /> WhatsApp <ExternalLink size={10} /></a>}
            </div>
            <div className="mt-1 text-[12px] text-[#6c7872]">
              {[lead.configuration, lead.propertyType].filter(Boolean).join(" ") || "Requirement not captured"} · {formatBudgetRange(lead.minBudget, lead.maxBudget)} · {lead.localityName ?? "Any locality"} · via {lead.sourceName ?? "—"}
            </div>
          </div>
          <button onClick={onClose} className="icon-button" aria-label="Close"><X size={17} /></button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Stage">
            <select
              className={selectCls}
              value={lead.status}
              onChange={(e) => {
                const status = e.target.value as (typeof LEAD_STATUSES)[number];
                if (status === "lost") return setPanel("lost");
                setStatus.mutate({ id: lead.id, status });
              }}
            >
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          <Field label="Owner">
            <select
              className={selectCls}
              value={lead.assignedTo ?? ""}
              disabled={!me.data?.isAdmin}
              onChange={(e) => assign.mutate({ id: lead.id, profileId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Auto-route now</option>
              {lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        </div>
        {lead.assignmentReason && <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#7f8983]"><Bot size={12} className="text-[#5d8b6d]" /> {lead.assignmentReason}</div>}

        {/* Next action */}
        {!closed && (
          <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${lead.isOverdue ? "border-[#f2c9bc] bg-[#fdf1ec]" : "border-[#dfe6dc] bg-[#f1f6f1]"}`}>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[.14em] text-[#8a958e]">Next action</div>
              <div className="mt-0.5 truncate text-[13.5px] font-bold text-[#253531]">{lead.nextAction ?? "Set a next action"}</div>
              <div className={`text-[11.5px] ${lead.isOverdue ? "font-bold text-[#c4441f]" : "text-[#6c7872]"}`}>{dueLabel(lead.nextFollowUpAt)}</div>
            </div>
            {nextTask && (
              <div className="flex gap-2">
                <button onClick={() => snooze.mutate({ id: nextTask.id, dueAt: new Date(Date.now() + 86_400_000) })} className="flex h-8 items-center gap-1 rounded-lg border border-[#dedbd3] bg-white px-3 text-[11.5px] font-semibold"><Clock size={13} /> Tomorrow</button>
                <button onClick={() => complete.mutate({ id: nextTask.id })} className="flex h-8 items-center gap-1 rounded-lg bg-[#243b35] px-3 text-[11.5px] font-bold text-white"><Check size={13} /> Done</button>
              </div>
            )}
          </div>
        )}

        {/* Quick actions */}
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { k: "call" as const, label: "Log call", Icon: PhoneCall },
            { k: "message" as const, label: "Send message", Icon: Send },
            { k: "visit" as const, label: "Book site visit", Icon: CalendarPlus },
            { k: "note" as const, label: "Add note", Icon: NotebookPen },
          ].map(({ k, label, Icon }) => (
            <button key={k} onClick={() => setPanel(panel === k ? null : k)} data-active={panel === k} className="flex h-8 items-center gap-1.5 rounded-lg border border-[#e1e2dc] bg-white px-3 text-[11.5px] font-semibold text-[#3b4a44] data-[active=true]:border-[#e4512a] data-[active=true]:text-[#e4512a]">
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        {panel && <ActionPanel panel={panel} data={data} close={() => setPanel(null)} />}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-[#ebe8e0] px-5 py-2.5 scrollbar-thin">
        {TABS.map((t) => (
          <button key={t} className="tab-btn" data-active={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === "Tasks" && ` · ${data.tasks.filter((x) => x.status === "open").length}`}
            {t === "Matches" && ` · ${data.matches.length}`}
          </button>
        ))}
      </div>
      <div className="px-6 py-5">
        {tab === "Timeline" && <Timeline data={data} />}
        {tab === "Tasks" && <Tasks data={data} />}
        {tab === "Matches" && <Matches data={data} openVisit={() => setPanel("visit")} />}
        {tab === "Profile" && <Profile data={data} />}
        {tab === "Automation" && <AutomationLog data={data} />}
      </div>
    </div>
  );
}

function ActionPanel({ panel, data, close }: { panel: Exclude<Panel, null>; data: LeadDetail; close: () => void }) {
  const { lead } = data;
  const refresh = useRefreshCrm();
  const lookups = trpc.crm.lookups.useQuery();
  const done = (msg: string) => () => { refresh(); toast.success(msg); close(); };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const log = trpc.crm.leads.logActivity.useMutation({ onSuccess: done("Logged"), onError });
  const send = trpc.crm.leads.sendMessage.useMutation({ onSuccess: done("Message sent"), onError });
  const book = trpc.crm.visits.schedule.useMutation({ onSuccess: done("Visit booked — confirmation sent to buyer"), onError });
  const lost = trpc.crm.leads.setStatus.useMutation({ onSuccess: done("Marked lost"), onError });
  const [template, setTemplate] = useState("");
  const preview = trpc.crm.leads.previewMessage.useQuery({ id: lead.id, templateKey: template }, { enabled: !!template });
  const tomorrow = new Date(Date.now() + 86_400_000);
  tomorrow.setUTCHours(5, 30, 0, 0); // 11:00 IST

  const box = "mt-3 rounded-xl border border-[#e6e2d9] bg-[#fbfaf6] p-4";
  if (panel === "call")
    return (
      <form
        className={box}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const next = String(f.get("next") || "");
          log.mutate({ id: lead.id, activityType: "call", outcome: String(f.get("outcome")), subject: `Call — ${String(f.get("outcome")).replace(/_/g, " ")}`, body: String(f.get("body") || "") || undefined, nextFollowUpAt: next ? fromLocalInput(next) : null, nextActionTitle: String(f.get("nextTitle") || "") || undefined });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Outcome">
            <select name="outcome" className={selectCls} defaultValue="connected">
              <option value="connected">Connected</option>
              <option value="no_answer">No answer</option>
              <option value="busy">Busy / call back</option>
              <option value="wrong_number">Wrong number</option>
            </select>
          </Field>
          <Field label="Next follow-up (optional)"><input name="next" type="datetime-local" className={inputCls} /></Field>
          <div className="sm:col-span-2"><Field label="What was discussed"><textarea name="body" rows={2} className={inputCls} placeholder="Budget confirmed, wants east-facing…" /></Field></div>
          <Field label="Next action title"><input name="nextTitle" className={inputCls} placeholder="e.g. Send cost sheet" /></Field>
        </div>
        <div className="mt-3 flex justify-end"><button disabled={log.isPending} className="h-8 rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Save call</button></div>
      </form>
    );
  if (panel === "message")
    return (
      <div className={box}>
        <Field label="Template">
          <select className={selectCls} value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value="">Choose a template…</option>
            {lookups.data?.templates.map((t) => <option key={t.key} value={t.key}>{t.name} · {t.channel}</option>)}
          </select>
        </Field>
        {template && (
          <div className="mt-3 whitespace-pre-wrap rounded-lg border border-[#d9e6db] bg-[#eef6ef] p-3 text-[12px] leading-relaxed text-[#2f4a3b]">{preview.data?.body ?? "Rendering…"}</div>
        )}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[11px] text-[#8a958e]">Placeholders are filled from the lead, owner and matched inventory.</span>
          <button disabled={!template || send.isPending} onClick={() => send.mutate({ id: lead.id, templateKey: template })} className="flex h-8 items-center gap-1.5 rounded-lg bg-[#2c7650] px-4 text-[12px] font-bold text-white disabled:opacity-50"><Send size={13} /> Send</button>
        </div>
      </div>
    );
  if (panel === "visit") {
    const matchIds = new Set(data.matches.map((m) => m.propertyId));
    const props = [...(lookups.data?.properties ?? [])].sort((a, b) => Number(matchIds.has(b.id)) - Number(matchIds.has(a.id)));
    return (
      <form
        className={box}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          book.mutate({ leadId: lead.id, propertyId: Number(f.get("propertyId")), scheduledAt: fromLocalInput(String(f.get("at"))), meetingPoint: String(f.get("meet") || "") || null });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Project">
            <select name="propertyId" className={selectCls} required>
              {props.map((p) => <option key={p.id} value={p.id}>{matchIds.has(p.id) ? "★ " : ""}{p.name}</option>)}
            </select>
          </Field>
          <Field label="When"><input name="at" type="datetime-local" required defaultValue={toLocalInput(tomorrow)} className={inputCls} /></Field>
          <div className="sm:col-span-2"><Field label="Meeting point"><input name="meet" className={inputCls} placeholder="Sales office (default)" /></Field></div>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[11px] text-[#8a958e]">Buyer gets a WhatsApp confirmation now and a reminder 24h before.</span>
          <button disabled={book.isPending} className="h-8 rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Book visit</button>
        </div>
      </form>
    );
  }
  if (panel === "note")
    return (
      <form
        className={box}
        onSubmit={(e) => {
          e.preventDefault();
          const body = String(new FormData(e.currentTarget).get("body") || "");
          if (body) log.mutate({ id: lead.id, activityType: "note", subject: "Note", body });
        }}
      >
        <textarea name="body" rows={3} className={inputCls} placeholder="Add context for the team…" autoFocus />
        <div className="mt-3 flex justify-end"><button className="h-8 rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Save note</button></div>
      </form>
    );
  return (
    <form
      className={box}
      onSubmit={(e) => {
        e.preventDefault();
        const reason = String(new FormData(e.currentTarget).get("reason") || "");
        lost.mutate({ id: lead.id, status: "lost", reason });
      }}
    >
      <Field label="Why was this lead lost?">
        <select name="reason" className={selectCls}>
          {["Bought elsewhere", "Budget mismatch", "Location mismatch", "Not reachable", "Plan dropped", "Loan not approved", "Fake / junk enquiry"].map((r) => <option key={r}>{r}</option>)}
        </select>
      </Field>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={close} className="h-8 rounded-lg border border-[#dedbd3] bg-white px-3 text-[12px]">Cancel</button>
        <button className="h-8 rounded-lg bg-[#b34d39] px-4 text-[12px] font-bold text-white">Mark lost</button>
      </div>
    </form>
  );
}

const DOT: Record<string, string> = { call: "#e8b44e", whatsapp: "#4ca66d", email: "#6f9acb", meeting: "#8eaed3", note: "#a7b0aa", stage_change: "#e4512a", assignment: "#735d83", system: "#c3bdb2" };

function Timeline({ data }: { data: LeadDetail }) {
  if (!data.activities.length) return <div className="text-[12px] text-[#8a958e]">No activity yet.</div>;
  return (
    <ol className="space-y-4">
      {data.activities.map((a) => {
        const meta = (a.metadata ?? {}) as { automated?: boolean; direction?: string };
        return (
          <li key={a.id} className="flex gap-3">
            <span className="timeline-dot" style={{ background: DOT[a.activityType] ?? "#c3bdb2" }} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-bold text-[#2a3934]">{a.subject ?? a.activityType}</span>
                {meta.automated && <span className="chip bg-[#e7eee8] text-[#4b775b]"><Bot size={10} /> auto</span>}
                {meta.direction === "inbound" && <span className="chip bg-[#dff3e8] text-[#24724e]">from buyer</span>}
              </div>
              {a.body && <div className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-[#5f6c66]">{a.body}</div>}
              <div className="mt-1 text-[10.5px] text-[#a2a9a4]">{fmtDateTime(a.activityAt)}{a.by ? ` · ${a.by}` : ""}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Tasks({ data }: { data: LeadDetail }) {
  const refresh = useRefreshCrm();
  const complete = trpc.crm.tasks.complete.useMutation({ onSuccess: refresh });
  const create = trpc.crm.tasks.create.useMutation({ onSuccess: () => { refresh(); toast.success("Task added"); }, onError: (e) => toast.error(errorMessage(e)) });
  const tomorrow = new Date(Date.now() + 86_400_000);
  return (
    <div>
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          create.mutate({ leadId: data.lead.id, taskType: "follow_up", title: String(f.get("title")), dueAt: fromLocalInput(String(f.get("due"))), priority: "medium" });
          e.currentTarget.reset();
        }}
      >
        <input name="title" required placeholder="New task, e.g. Send floor plans" className={`${inputCls} min-w-[220px] flex-1`} />
        <input name="due" type="datetime-local" required defaultValue={toLocalInput(tomorrow)} className={`${inputCls} w-[200px]`} />
        <button className="h-[38px] rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Add</button>
      </form>
      <div className="space-y-2">
        {data.tasks.map((t) => (
          <div key={t.id} className={`flex items-center gap-3 rounded-xl border border-[#ebe8e0] bg-white px-3 py-2.5 ${t.status !== "open" ? "opacity-55" : ""}`}>
            <button disabled={t.status !== "open"} onClick={() => complete.mutate({ id: t.id })} className={`flex h-5 w-5 flex-none items-center justify-center rounded-md border ${t.status === "completed" ? "border-[#4ca66d] bg-[#4ca66d] text-white" : "border-[#cfd3cc]"}`}>
              {t.status === "completed" && <Check size={12} />}
            </button>
            <div className="min-w-0 flex-1">
              <div className={`truncate text-[12.5px] font-semibold ${t.status === "cancelled" ? "line-through" : ""}`}>{t.title}</div>
              <div className="text-[11px] text-[#8a958e]">{t.taskType.replace("_", " ")} · {t.ownerName} · {t.status === "open" ? dueLabel(t.dueAt) : t.status}</div>
            </div>
            {t.priority === "urgent" || t.priority === "high" ? <span className="chip bg-[#fae8e1] text-[#9e402f]">{t.priority}</span> : null}
          </div>
        ))}
      </div>
      {data.visits.length > 0 && (
        <>
          <div className="eyebrow mb-2 mt-6">Site visits</div>
          {data.visits.map((v) => (
            <div key={v.id} className="mb-2 rounded-xl border border-[#ebe8e0] bg-white px-3 py-2.5 text-[12px]">
              <span className="font-bold">{v.projectName}</span> · {fmtDateTime(v.scheduledAt)} · <span className="capitalize">{v.status.replace("_", " ")}</span>
              {v.outcome && <span> · {v.outcome.replace(/_/g, " ")}</span>}
              {v.feedback && <div className="mt-1 text-[#6c7872]">“{v.feedback}”</div>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Matches({ data, openVisit }: { data: LeadDetail; openVisit: () => void }) {
  const refresh = useRefreshCrm();
  const rematch = trpc.crm.leads.rematch.useMutation({ onSuccess: (r) => { refresh(); toast.success(`${r.matches} matching projects`); } });
  const shortlist = trpc.crm.leads.shortlist.useMutation({ onSuccess: refresh });
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12px] text-[#7f8983]">Scored on locality, budget, type and configuration against live inventory.</span>
        <button onClick={() => rematch.mutate({ id: data.lead.id })} className="flex items-center gap-1 text-[11.5px] font-bold text-[#e4512a]"><RefreshCw size={12} /> Re-match</button>
      </div>
      {data.matches.length === 0 && <div className="rounded-xl border border-dashed border-[#dcd8cf] p-6 text-center text-[12px] text-[#8a958e]">No live project fits yet. Add budget and locality, or widen inventory.</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        {data.matches.map((m) => (
          <div key={m.id} className="rounded-xl border border-[#ebe8e0] bg-white p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[13px] font-bold">{m.projectName}</div>
                <div className="text-[11px] text-[#8a958e]">{m.localityName} · {m.configuration}</div>
              </div>
              <span className="mono rounded-md bg-[#e7eee8] px-1.5 py-0.5 text-[11px] font-bold text-[#2d5941]">{m.matchScore}</span>
            </div>
            <div className="mt-2 text-[12px] font-bold text-[#394942]">{formatINR(m.minPrice)} – {formatINR(m.maxPrice).replace("₹", "")}</div>
            <div className="mt-1 text-[11px] text-[#5d8b6d]">{m.matchReason}</div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => shortlist.mutate({ matchId: m.id, value: !m.isShortlisted })} className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${m.isShortlisted ? "border-[#e9c46a] bg-[#fbf2dc] text-[#8a6416]" : "border-[#e1e2dc]"}`}><Star size={11} /> {m.isShortlisted ? "Shortlisted" : "Shortlist"}</button>
              <button onClick={openVisit} className="rounded-md border border-[#e1e2dc] px-2 py-1 text-[11px] font-semibold">Book visit</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Profile({ data }: { data: LeadDetail }) {
  const { lead } = data;
  const refresh = useRefreshCrm();
  const lookups = trpc.crm.lookups.useQuery();
  const me = trpc.crm.me.useQuery();
  const update = trpc.crm.leads.update.useMutation({ onSuccess: () => { refresh(); toast.success("Saved — re-scored and re-matched"); }, onError: (e) => toast.error(errorMessage(e)) });
  const del = trpc.crm.leads.delete.useMutation({ onSuccess: () => { refresh(); toast.success("Lead deleted"); window.location.assign("/leads"); } });
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const s = (k: string) => String(f.get(k) ?? "").trim();
        const lakhs = (k: string) => (s(k) ? Math.round(Number(s(k)) * 1e5) : null);
        update.mutate({
          id: lead.id, fullName: s("fullName"), phone: s("phone"), email: s("email") || "", localityId: s("localityId") ? Number(s("localityId")) : null,
          propertyType: (s("propertyType") || null) as never, configuration: s("configuration") || null, minBudget: lakhs("minBudget"), maxBudget: lakhs("maxBudget"),
          purchaseTimeline: s("timeline") as never, leadType: s("leadType") as never, notes: s("notes") || null, consentToContact: f.get("consent") === "on",
        });
      }}
    >
      <Field label="Name"><input name="fullName" defaultValue={lead.fullName} className={inputCls} /></Field>
      <Field label="Mobile"><input name="phone" defaultValue={lead.phone} className={inputCls} /></Field>
      <Field label="Email"><input name="email" type="email" defaultValue={lead.email ?? ""} className={inputCls} /></Field>
      <Field label="Locality">
        <select name="localityId" defaultValue={lead.localityId ?? ""} className={selectCls}>
          <option value="">Any</option>
          {lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <Field label="Min budget (₹ lakh)"><input name="minBudget" type="number" step="0.5" defaultValue={lead.minBudget ? Number(lead.minBudget) / 1e5 : ""} className={inputCls} /></Field>
      <Field label="Max budget (₹ lakh)"><input name="maxBudget" type="number" step="0.5" defaultValue={lead.maxBudget ? Number(lead.maxBudget) / 1e5 : ""} className={inputCls} /></Field>
      <Field label="Property type">
        <select name="propertyType" defaultValue={lead.propertyType ?? ""} className={selectCls}>
          <option value="">Any</option>
          {PROPERTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="Configuration"><input name="configuration" defaultValue={lead.configuration ?? ""} className={inputCls} /></Field>
      <Field label="Timeline">
        <select name="timeline" defaultValue={lead.purchaseTimeline} className={selectCls}>
          {TIMELINES.map((t) => <option key={t} value={t}>{TIMELINE_LABEL[t]}</option>)}
        </select>
      </Field>
      <Field label="Lead type">
        <select name="leadType" defaultValue={lead.leadType} className={selectCls}>
          {LEAD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      <div className="sm:col-span-2"><Field label="Notes"><textarea name="notes" rows={3} defaultValue={lead.notes ?? ""} className={inputCls} /></Field></div>
      <label className="flex items-center gap-2 text-[12px] text-[#5d6a63] sm:col-span-2"><input type="checkbox" name="consent" defaultChecked={lead.consentToContact} className="accent-[#e4512a]" /> OK to message on WhatsApp / SMS / email</label>
      <div className="grid gap-1 text-[11px] text-[#8a958e] sm:col-span-2">
        <span>Created {fmtDateTime(lead.createdAt)} · first contact {lead.firstContactedAt ? relative(lead.firstContactedAt).replace(" ago", "") + " ago" : "pending"} · {lead.contactAttempts} contact attempts</span>
        {lead.utmSource && <span>Campaign: {lead.utmSource} / {lead.utmCampaign}</span>}
        {lead.tags?.length ? <span>Tags: {lead.tags.join(", ")}</span> : null}
      </div>
      <div className="flex justify-between sm:col-span-2">
        {me.data?.isAdmin ? <button type="button" onClick={() => confirm(`Delete ${lead.fullName} and all history?`) && del.mutate({ id: lead.id })} className="text-[11.5px] font-semibold text-[#b34d39]">Delete lead</button> : <span />}
        <button disabled={update.isPending} className="h-9 rounded-lg bg-[#243b35] px-5 text-[12px] font-bold text-white">Save profile</button>
      </div>
    </form>
  );
}

function AutomationLog({ data }: { data: LeadDetail }) {
  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow mb-2">Rules that ran</div>
        {data.automation.length === 0 && <div className="text-[12px] text-[#8a958e]">No automations yet.</div>}
        <div className="space-y-2">
          {data.automation.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#ebe8e0] bg-white px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12.5px] font-bold"><Bot size={13} className="text-[#5d8b6d]" /> {r.ruleName}</span>
                <span className="text-[10.5px] text-[#a2a9a4]">{fmtDateTime(r.createdAt)}</span>
              </div>
              {r.detail && <div className="mt-1 whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#5f6c66]">{r.detail}</div>}
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2">Messages</div>
        {data.messages.length === 0 && <div className="text-[12px] text-[#8a958e]">No messages yet.</div>}
        {data.messages.map((m) => (
          <div key={m.id} className="mb-2 rounded-xl border border-[#ebe8e0] bg-white px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold capitalize text-[#2a3934]">{m.channel} → {m.toAddress}</span>
              <span className={`chip ${m.status === "sent" ? "bg-[#dff3e8] text-[#24724e]" : m.status === "failed" ? "bg-[#fae8e1] text-[#9e402f]" : m.status === "queued" ? "bg-[#f9f1df] text-[#9a681e]" : "bg-[#eef2f5] text-[#54636c]"}`}>{m.status}{m.status === "queued" ? ` · ${fmtDateTime(m.scheduledFor)}` : ""}</span>
            </div>
            <div className="mt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#5f6c66]">{m.body}</div>
            {m.error && <div className="mt-1 text-[11px] text-[#b34d39]">{m.error}</div>}
          </div>
        ))}
      </div>
      <div className="text-[11px] text-[#9aa19c]">Stage history: {data.activities.filter((a) => a.activityType === "stage_change").map((a) => a.newStatus).reverse().map((s) => STATUS_LABEL[s as keyof typeof STATUS_LABEL]).join(" → ") || "—"} {data.lead.status && <StatusBadge status={data.lead.status} />}</div>
    </div>
  );
}
