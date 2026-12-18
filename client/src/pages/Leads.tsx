import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { Download, Upload, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { LEAD_STATUSES, STATUS_LABEL, formatBudgetRange } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useDesk, useRefreshCrm } from "@/lib/crm";
import { Avatar, Empty, Loading, PageHeader, StatusBadge, TempBadge, dueLabel, relative, selectCls } from "@/components/crm/ui";

const VIEWS = [
  { k: "priority", label: "Priority" },
  { k: "mine", label: "Mine" },
  { k: "new", label: "New" },
  { k: "hot", label: "Hot" },
  { k: "overdue", label: "Overdue" },
  { k: "unassigned", label: "Unassigned" },
  { k: "all", label: "All" },
] as const;

/** Minimal RFC-4180-ish CSV parser (quotes, commas, newlines in quotes). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

export default function Leads() {
  const params = new URLSearchParams(useSearch());
  const lookups = trpc.crm.lookups.useQuery();
  const me = trpc.crm.me.useQuery();
  const [view, setView] = useState<(typeof VIEWS)[number]["k"]>(params.get("status") || params.get("search") || params.get("locality") ? "all" : "priority");
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [localityId, setLocalityId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [sort, setSort] = useState<"priority" | "newest" | "score" | "budget">("priority");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const { openLead } = useDesk();
  const refresh = useRefreshCrm();
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setSearch(params.get("search") ?? ""); if (params.get("status")) setStatus(params.get("status")!); }, [params.get("search"), params.get("status")]);
  useEffect(() => {
    const name = params.get("locality");
    if (name && lookups.data) setLocalityId(String(lookups.data.localities.find((l) => l.name === name)?.id ?? ""));
  }, [params.get("locality"), lookups.data]);

  const input = useMemo(
    () => ({ view, search: search || undefined, status: (status || undefined) as never, localityId: localityId ? Number(localityId) : undefined, assignedTo: assignedTo ? Number(assignedTo) : undefined, sourceId: sourceId ? Number(sourceId) : undefined, sort }),
    [view, search, status, localityId, assignedTo, sourceId, sort],
  );
  const q = trpc.crm.leads.list.useQuery(input, { placeholderData: (prev) => prev });
  const bulk = trpc.crm.leads.bulkAssign.useMutation({ onSuccess: (r) => { refresh(); setSelected(new Set()); toast.success(`${r.updated} leads reassigned`); }, onError: (e) => toast.error(errorMessage(e)) });
  const importer = trpc.crm.leads.import.useMutation({
    onSuccess: (r) => { refresh(); toast.success(`Imported ${r.created} new, merged ${r.merged} existing${r.errors.length ? ` · ${r.errors.length} skipped` : ""}`); if (r.errors.length) console.warn(r.errors); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const exportCsv = () => {
    const rows = q.data?.rows ?? [];
    const cols = ["publicId", "fullName", "phone", "email", "status", "temperature", "score", "localityName", "sourceName", "ownerName", "configuration", "minBudget", "maxBudget", "nextAction", "nextFollowUpAt", "createdAt"] as const;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c] instanceof Date ? (r[c] as Date).toISOString() : r[c])).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const rows = q.data?.rows ?? [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div>
      <PageHeader
        eyebrow="Sales desk"
        title="Leads"
        subtitle="Sorted by what needs you first: overdue, hot, then soonest follow-up. Every open lead always has an owner and a next action."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const rows = parseCsv(await file.text());
              if (!rows.length) return toast.error("No rows found in that CSV");
              importer.mutate({ rows, source: "CSV import" });
              e.target.value = "";
            }} />
            <button onClick={() => fileRef.current?.click()} disabled={importer.isPending} className="flex h-9 items-center gap-1.5 rounded-lg border border-[#dedbd3] bg-white px-3 text-[12px] font-semibold"><Upload size={14} /> {importer.isPending ? "Importing…" : "Import CSV"}</button>
            <button onClick={exportCsv} className="flex h-9 items-center gap-1.5 rounded-lg border border-[#dedbd3] bg-white px-3 text-[12px] font-semibold"><Download size={14} /> Export</button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-1">
        {VIEWS.map((v) => <button key={v.k} className="tab-btn" data-active={view === v.k} onClick={() => setView(v.k)}>{v.label}</button>)}
      </div>
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" className="field-input lg:col-span-2" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}><option value="">All stages</option>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        <select value={localityId} onChange={(e) => setLocalityId(e.target.value)} className={selectCls}><option value="">All localities</option>{lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className={selectCls}><option value="">All owners</option>{lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <div className="flex gap-2">
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={selectCls}><option value="">All sources</option>{lookups.data?.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select value={sort} onChange={(e) => setSort(e.target.value as never)} className={selectCls} title="Sort"><option value="priority">Priority</option><option value="newest">Newest</option><option value="score">Score</option><option value="budget">Budget</option></select>
        </div>
      </div>

      {me.data?.isAdmin && selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[#f2c9bc] bg-[#fdf1ec] px-4 py-2.5 text-[12px]">
          <UserRoundCheck size={15} className="text-[#c4441f]" /> <strong>{selected.size} selected</strong>
          <select className="field-input !w-auto !py-1.5" defaultValue="" onChange={(e) => e.target.value && bulk.mutate({ ids: Array.from(selected), profileId: e.target.value === "auto" ? null : Number(e.target.value) })}>
            <option value="" disabled>Reassign to…</option>
            <option value="auto">Auto-route by locality</option>
            {lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-[11px] font-bold text-[#8a958e]">Clear</button>
        </div>
      )}

      <div className="panel overflow-hidden">
        <div className="hidden grid-cols-[28px_1.6fr_.9fr_.8fr_.8fr_1.3fr_.8fr] gap-3 border-b border-[#eeeae2] bg-[#fcfbf8] px-5 py-3 text-[10px] font-bold uppercase tracking-[.14em] text-[#9aa19c] md:grid">
          <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} className="accent-[#e4512a]" />
          <span>Lead</span><span>Requirement</span><span>Budget</span><span>Stage</span><span>Next action</span><span>Owner</span>
        </div>
        {!q.data && <Loading />}
        {q.data && rows.length === 0 && <Empty title="No leads match">Try another view or clear filters.</Empty>}
        {rows.map((l) => (
          <div key={l.id} className={`lead-row grid cursor-pointer grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 md:grid-cols-[28px_1.6fr_.9fr_.8fr_.8fr_1.3fr_.8fr] ${l.temperature === "hot" ? "hot-rail" : ""}`} onClick={() => openLead(l.id)}>
            <input type="checkbox" className="hidden accent-[#e4512a] md:block" checked={selected.has(l.id)} onClick={(e) => e.stopPropagation()} onChange={() => setSelected((s) => { const n = new Set(s); n.has(l.id) ? n.delete(l.id) : n.add(l.id); return n; })} />
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={l.fullName} />
              <div className="min-w-0">
                <div className="flex items-center gap-2 truncate text-[13px] font-bold text-[#253531]">{l.fullName} <TempBadge temperature={l.temperature} score={l.score} /></div>
                <div className="mt-0.5 truncate text-[11px] text-[#8a958e]">{l.localityName ?? "Any locality"} · {l.sourceName} · {relative(l.createdAt)}</div>
              </div>
            </div>
            <div className="hidden truncate text-[11.5px] text-[#68746e] md:block">{[l.configuration, l.propertyType].filter(Boolean).join(" ") || "—"}</div>
            <div className="hidden text-[12px] font-bold text-[#33433d] md:block">{formatBudgetRange(l.minBudget, l.maxBudget)}</div>
            <div className="hidden md:block"><StatusBadge status={l.status} /></div>
            <div className="min-w-0 text-right md:text-left">
              <div className="truncate text-[11.5px] font-semibold text-[#45544d]">{l.nextAction ?? "—"}</div>
              <div className={`text-[11px] ${l.isOverdue ? "font-bold text-[#c4441f]" : "text-[#8a958e]"}`}>{["won", "lost"].includes(l.status) ? STATUS_LABEL[l.status as "won"] : dueLabel(l.nextFollowUpAt)}</div>
            </div>
            <div className="hidden truncate text-[11.5px] text-[#5f6c66] md:block">{l.ownerName ?? <span className="text-[#c4441f]">Unassigned</span>}</div>
          </div>
        ))}
        {q.data && <div className="border-t border-[#eeeae2] px-5 py-3 text-[11px] text-[#9aa19c]">Showing {rows.length} of {q.data.total}</div>}
      </div>
    </div>
  );
}
