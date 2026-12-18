import { useState } from "react";
import { Check, Clock, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useDesk, useRefreshCrm } from "@/lib/crm";
import { Empty, Loading, PageHeader, TempBadge, dueLabel, fmtDateTime } from "@/components/crm/ui";

const TZ = "Asia/Kolkata";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

export default function Tasks() {
  const me = trpc.crm.me.useQuery();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [status, setStatus] = useState<"open" | "completed">("open");
  const q = trpc.crm.tasks.list.useQuery({ scope, status });
  const { openLead } = useDesk();
  const refresh = useRefreshCrm();
  const complete = trpc.crm.tasks.complete.useMutation({ onSuccess: () => { refresh(); toast.success("Done — next action rolled forward"); } });
  const snooze = trpc.crm.tasks.snooze.useMutation({ onSuccess: () => { refresh(); toast("Moved to tomorrow"); } });

  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000));
  const groups: { title: string; tone: string; items: NonNullable<typeof q.data> }[] = [
    { title: "Overdue", tone: "text-[#c4441f]", items: [] },
    { title: "Today", tone: "text-[#253531]", items: [] },
    { title: "Tomorrow", tone: "text-[#253531]", items: [] },
    { title: "Later", tone: "text-[#6c7872]", items: [] },
  ];
  if (status === "open")
    for (const t of q.data ?? []) {
      const due = new Date(t.dueAt);
      const g = t.isOverdue ? 0 : dayKey(due) === today ? 1 : dayKey(due) === tomorrow ? 2 : 3;
      groups[g].items.push(t);
    }

  return (
    <div>
      <PageHeader
        eyebrow="Follow-ups"
        title="Today's work, in order"
        subtitle="Tasks are created by the playbook (first calls, visit prep, cost sheets, re-engagement) and by you. Completing one rolls the lead's next action forward automatically."
        actions={
          <div className="flex gap-1">
            <button className="tab-btn" data-active={scope === "mine"} onClick={() => setScope("mine")}>Mine</button>
            {me.data?.isAdmin && <button className="tab-btn" data-active={scope === "team"} onClick={() => setScope("team")}>Whole team</button>}
            <span className="mx-2 w-px bg-[#e1ded6]" />
            <button className="tab-btn" data-active={status === "open"} onClick={() => setStatus("open")}>Open</button>
            <button className="tab-btn" data-active={status === "completed"} onClick={() => setStatus("completed")}>Done</button>
          </div>
        }
      />
      {!q.data && <Loading />}
      {q.data && q.data.length === 0 && <div className="panel"><Empty title={status === "open" ? "Nothing pending" : "Nothing completed yet"}>{status === "open" ? "Your desk is clear. New leads will drop tasks here automatically." : ""}</Empty></div>}
      {status === "completed" && (q.data?.length ?? 0) > 0 && (
        <div className="panel divide-y divide-[#f0eee8]">
          {q.data!.map((t) => (
            <button key={t.id} onClick={() => t.leadId && openLead(t.leadId)} className="flex w-full items-center gap-3 px-5 py-3 text-left">
              <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#4ca66d] text-white"><Check size={12} /></span>
              <div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold">{t.title}</div><div className="text-[11px] text-[#8a958e]">{t.leadName} · {t.ownerName}</div></div>
              <span className="text-[11px] text-[#8a958e]">{fmtDateTime(t.completedAt)}</span>
            </button>
          ))}
        </div>
      )}
      {status === "open" &&
        groups.filter((g) => g.items.length).map((g) => (
          <section key={g.title} className="mb-7">
            <div className={`mb-2 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[.12em] ${g.tone}`}>{g.title} <span className="mono text-[#9aa19c]">{g.items.length}</span></div>
            <div className="panel divide-y divide-[#f0eee8]">
              {g.items.map((t) => (
                <div key={t.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 ${t.priority === "urgent" ? "hot-rail" : ""}`}>
                  <button onClick={() => complete.mutate({ id: t.id })} className="flex h-5 w-5 flex-none items-center justify-center rounded-md border border-[#cfd3cc] hover:border-[#4ca66d] hover:bg-[#e5f3e9]" title="Mark done"><Check size={12} className="text-transparent hover:text-[#4ca66d]" /></button>
                  <button onClick={() => t.leadId && openLead(t.leadId)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-2 truncate text-[13px] font-bold text-[#253531]">
                      {t.title}
                      {(t.priority === "urgent" || t.priority === "high") && <span className="chip bg-[#fae8e1] text-[#9e402f]">{t.priority}</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 truncate text-[11.5px] text-[#7a8680]">
                      {t.leadName ?? "General"} {t.leadTemperature && <TempBadge temperature={t.leadTemperature} />} {scope === "team" && <>· {t.ownerName}</>}
                    </div>
                  </button>
                  <div className={`w-[130px] text-right text-[11.5px] ${t.isOverdue ? "font-bold text-[#c4441f]" : "text-[#6c7872]"}`}>{dueLabel(t.dueAt)}</div>
                  <div className="flex gap-1.5">
                    {t.leadPhone && <a href={`tel:${t.leadPhone}`} className="icon-button !h-8 !w-8" title="Call"><Phone size={14} /></a>}
                    {t.leadPhone && <a href={`https://wa.me/${t.leadPhone.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`} target="_blank" rel="noreferrer" className="icon-button !h-8 !w-8" title="WhatsApp"><MessageCircle size={14} /></a>}
                    <button onClick={() => snooze.mutate({ id: t.id, dueAt: new Date(Date.now() + 86_400_000) })} className="icon-button !h-8 !w-8" title="Tomorrow"><Clock size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}
