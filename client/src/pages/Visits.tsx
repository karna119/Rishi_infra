import { useState } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { errorMessage, useDesk, useRefreshCrm } from "@/lib/crm";
import { Empty, Loading, PageHeader, fmtDateTime, fmtTime, fromLocalInput, toLocalInput } from "@/components/crm/ui";

const OUTCOMES = [
  { k: "interested", label: "Interested", cls: "bg-[#dff3e8] text-[#24724e]" },
  { k: "negotiation_started", label: "Negotiating", cls: "bg-[#f8e9e5] text-[#b34d39]" },
  { k: "needs_follow_up", label: "Undecided", cls: "bg-[#f9f1df] text-[#9a681e]" },
  { k: "not_interested", label: "Not interested", cls: "bg-[#f1efeb] text-[#8a8379]" },
] as const;

export default function Visits() {
  const q = trpc.crm.visits.list.useQuery();
  const { openLead } = useDesk();
  const refresh = useRefreshCrm();
  const [resched, setResched] = useState<number | null>(null);
  const update = trpc.crm.visits.update.useMutation({ onSuccess: () => { refresh(); setResched(null); toast.success("Visit updated — follow-ups scheduled"); }, onError: (e) => toast.error(errorMessage(e)) });
  if (!q.data) return <Loading />;
  const now = Date.now();
  const active = ["scheduled", "confirmed", "rescheduled"];
  const needsOutcome = q.data.filter((v) => active.includes(v.status) && +new Date(v.scheduledAt) < now);
  const upcoming = q.data.filter((v) => active.includes(v.status) && +new Date(v.scheduledAt) >= now);
  const past = q.data.filter((v) => !active.includes(v.status)).reverse().slice(0, 30);

  const byDay = new Map<string, typeof upcoming>();
  for (const v of upcoming) {
    const k = new Date(v.scheduledAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });
    byDay.set(k, [...(byDay.get(k) ?? []), v]);
  }

  const VisitRow = ({ v, outcome }: { v: (typeof q.data)[number]; outcome?: boolean }) => (
    <div className="flex flex-wrap items-center gap-4 px-5 py-3.5">
      <div className="w-[70px] flex-none text-center">
        <div className="font-serif text-[18px] font-semibold">{fmtTime(v.scheduledAt)}</div>
      </div>
      <button onClick={() => openLead(v.leadId)} className="min-w-0 flex-1 text-left">
        <div className="text-[13px] font-bold text-[#253531]">{v.leadName}</div>
        <div className="flex items-center gap-1 text-[11.5px] text-[#7a8680]"><MapPin size={11} /> {v.projectName} · {v.localityName} · {v.ownerName}</div>
        <div className="text-[10.5px] text-[#9aa19c]">{v.meetingPoint} · {v.reminderSentAt ? "reminder sent" : "reminder 24h before"}</div>
      </button>
      {resched === v.id ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); update.mutate({ id: v.id, scheduledAt: fromLocalInput(String(new FormData(e.currentTarget).get("at"))) }); }}>
          <input name="at" type="datetime-local" defaultValue={toLocalInput(new Date(v.scheduledAt))} className="field-input !py-1.5" />
          <button className="rounded-lg bg-[#243b35] px-3 text-[11.5px] font-bold text-white">Save</button>
        </form>
      ) : outcome ? (
        <div className="flex flex-wrap gap-1.5">
          {OUTCOMES.map((o) => <button key={o.k} onClick={() => update.mutate({ id: v.id, status: "completed", outcome: o.k })} className={`chip !px-2.5 !py-1.5 ${o.cls}`}>{o.label}</button>)}
          <button onClick={() => update.mutate({ id: v.id, status: "no_show" })} className="chip !px-2.5 !py-1.5 border border-[#e1e2dc] bg-white text-[#6c7872]">No-show</button>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <button onClick={() => update.mutate({ id: v.id, status: "confirmed" })} disabled={v.status === "confirmed"} className="chip !px-2.5 !py-1.5 bg-[#e9eff9] text-[#456891] disabled:opacity-50">{v.status === "confirmed" ? "Confirmed" : "Mark confirmed"}</button>
          <button onClick={() => setResched(v.id)} className="chip !px-2.5 !py-1.5 border border-[#e1e2dc] bg-white text-[#6c7872]">Reschedule</button>
          <button onClick={() => update.mutate({ id: v.id, status: "cancelled" })} className="chip !px-2.5 !py-1.5 border border-[#e1e2dc] bg-white text-[#6c7872]">Cancel</button>
        </div>
      )}
    </div>
  );

  return (
    <div>
      <PageHeader eyebrow="Field schedule" title="Site visits" subtitle="Buyers get a WhatsApp confirmation on booking and a reminder 24 hours before. Recording the outcome moves the lead and schedules the next step." />
      {needsOutcome.length > 0 && (
        <section className="mb-8">
          <div className="mb-2 text-[12px] font-bold uppercase tracking-[.12em] text-[#c4441f]">How did it go? · {needsOutcome.length}</div>
          <div className="panel divide-y divide-[#f0eee8] border-[#f2c9bc]">{needsOutcome.map((v) => <VisitRow key={v.id} v={v} outcome />)}</div>
        </section>
      )}
      {upcoming.length === 0 && needsOutcome.length === 0 && <div className="panel"><Empty title="No visits booked">Book one from any lead's drawer — matched projects are starred.</Empty></div>}
      {Array.from(byDay.entries()).map(([day, items]) => (
        <section key={day} className="mb-6">
          <div className="mb-2 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[.12em] text-[#253531]"><CalendarDays size={14} /> {day}</div>
          <div className="panel divide-y divide-[#f0eee8]">{items.map((v) => <VisitRow key={v.id} v={v} />)}</div>
        </section>
      ))}
      {past.length > 0 && (
        <section className="mt-10">
          <div className="eyebrow mb-2">History</div>
          <div className="panel divide-y divide-[#f0eee8]">
            {past.map((v) => (
              <button key={v.id} onClick={() => openLead(v.leadId)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left">
                <span className="w-[130px] text-[11.5px] text-[#7a8680]">{fmtDateTime(v.scheduledAt)}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{v.leadName} · {v.projectName}</span>
                <span className="chip bg-[#eef2f5] capitalize text-[#54636c]">{v.status.replace("_", " ")}</span>
                {v.outcome && <span className="chip bg-[#e8f3eb] capitalize text-[#39704e]">{v.outcome.replace(/_/g, " ")}</span>}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
