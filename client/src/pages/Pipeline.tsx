import { useState } from "react";
import { toast } from "sonner";
import { LEAD_STATUSES, STATUS_LABEL, formatBudgetRange, formatINR, type LeadStatus } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useDesk, useRefreshCrm, type LeadRow } from "@/lib/crm";
import { Loading, PageHeader, STATUS_COLOR, TempBadge, dueLabel, selectCls } from "@/components/crm/ui";

export default function Pipeline() {
  const lookups = trpc.crm.lookups.useQuery();
  const [owner, setOwner] = useState("");
  const q = trpc.crm.leads.list.useQuery({ view: "all", assignedTo: owner ? Number(owner) : undefined });
  const { openLead } = useDesk();
  const refresh = useRefreshCrm();
  const [over, setOver] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<number, LeadStatus>>({});
  const move = trpc.crm.leads.setStatus.useMutation({
    onSuccess: (l) => { refresh(); toast.success(`${l.fullName} → ${STATUS_LABEL[l.status as LeadStatus]}. Automations ran.`); },
    onError: (e, v) => { toast.error(errorMessage(e)); setOptimistic((o) => { const n = { ...o }; delete n[v.id]; return n; }); },
    onSettled: (_d, _e, v) => setTimeout(() => setOptimistic((o) => { const n = { ...o }; delete n[v.id]; return n; }), 800),
  });

  if (!q.data) return <Loading />;
  const rows = q.data.rows.map((r) => ({ ...r, status: optimistic[r.id] ?? r.status }));
  const drop = (status: LeadStatus, id: number) => {
    const lead = rows.find((r) => r.id === id);
    if (!lead || lead.status === status) return;
    let reason: string | undefined;
    if (status === "lost") {
      // A reason is required: open the lead, where Stage → Lost asks for one.
      toast("Choose a lost reason for this lead");
      openLead(id);
      return;
    }
    setOptimistic((o) => ({ ...o, [id]: status }));
    move.mutate({ id, status, reason });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Conversion flow"
        title="Pipeline"
        subtitle="Drag a card to change stage. Each move triggers its playbook — shortlist on Qualified, confirmations on Site visit, thank-you and referral ask on Won."
        actions={
          <select value={owner} onChange={(e) => setOwner(e.target.value)} className={`${selectCls} !w-[200px]`}>
            <option value="">Everyone</option>
            {lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        }
      />
      <div className="flex gap-3 overflow-x-auto pb-4 scrollbar-thin">
        {LEAD_STATUSES.map((status) => {
          const items = rows.filter((r) => r.status === status);
          const value = items.reduce((s, l) => s + Number(l.estimatedValue ?? 0), 0);
          return (
            <div
              key={status}
              className="kanban-col"
              data-over={over === status}
              onDragOver={(e) => { e.preventDefault(); setOver(status); }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={(e) => { e.preventDefault(); setOver(null); drop(status, Number(e.dataTransfer.getData("text/plain"))); }}
            >
              <div className="mb-3 px-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[12px] font-bold text-[#2a3934]"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[status] }} />{STATUS_LABEL[status]}</span>
                  <span className="mono text-[11px] text-[#7f8983]">{items.length}</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-[#9aa19c]">{formatINR(value)}</div>
              </div>
              <div className="space-y-2">
                {items.map((l) => <Card key={l.id} lead={l} onOpen={() => openLead(l.id)} />)}
                {items.length === 0 && <div className="rounded-xl border border-dashed border-[#d8d5cc] py-6 text-center text-[11px] text-[#a2a9a4]">Drop here</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Card({ lead, onOpen }: { lead: LeadRow; onOpen: () => void }) {
  return (
    <div draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", String(lead.id))} onClick={onOpen} className={`kanban-card ${lead.temperature === "hot" ? "hot-rail" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-bold text-[#253531]">{lead.fullName}</div>
          <div className="truncate text-[10.5px] text-[#8a958e]">{lead.localityName ?? "Any"} · {lead.configuration ?? lead.propertyType ?? "—"}</div>
        </div>
        <TempBadge temperature={lead.temperature} score={lead.score} />
      </div>
      <div className="mt-2 text-[11.5px] font-bold text-[#394942]">{formatBudgetRange(lead.minBudget, lead.maxBudget)}</div>
      {!["won", "lost"].includes(lead.status) && (
        <div className={`mt-2 truncate border-t border-[#f0eee8] pt-2 text-[10.5px] ${lead.isOverdue ? "font-bold text-[#c4441f]" : "text-[#6c7872]"}`}>
          {lead.nextAction} · {dueLabel(lead.nextFollowUpAt)}
        </div>
      )}
      <div className="mt-1 text-[10px] text-[#a2a9a4]">{lead.ownerName ?? "Unassigned"}</div>
    </div>
  );
}
