import { useState } from "react";
import { Building2, MapPin, Pencil, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { PROPERTY_TYPES, formatINR } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useDesk, useRefreshCrm, type Out } from "@/lib/crm";
import { Field, Loading, PageHeader, StatusBadge, TempBadge, inputCls, selectCls } from "@/components/crm/ui";

type Prop = Out["properties"]["list"][number];
const TONES = ["sand", "sage", "blue"];

export default function Inventory() {
  const q = trpc.crm.properties.list.useQuery();
  const me = trpc.crm.me.useQuery();
  const lookups = trpc.crm.lookups.useQuery();
  const [locality, setLocality] = useState("");
  const [type, setType] = useState("");
  const [editing, setEditing] = useState<Prop | "new" | null>(null);
  const [viewing, setViewing] = useState<Prop | null>(null);
  if (!q.data) return <Loading />;
  const rows = q.data.filter((p) => (!locality || String(p.localityId) === locality) && (!type || p.propertyType === type));

  return (
    <div>
      <PageHeader
        eyebrow="Inventory"
        title="Projects & availability"
        subtitle="Every lead is matched against active inventory on locality, zone, budget, type and BHK. Adding or editing a project re-matches all open leads instantly."
        actions={
          <>
            <select value={locality} onChange={(e) => setLocality(e.target.value)} className={`${selectCls} !w-[170px]`}><option value="">All localities</option>{lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <select value={type} onChange={(e) => setType(e.target.value)} className={`${selectCls} !w-[140px]`}><option value="">All types</option>{PROPERTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            {me.data?.isAdmin && <button onClick={() => setEditing("new")} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#243b35] px-3.5 text-[12px] font-bold text-white"><Plus size={15} /> Add project</button>}
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((p, i) => (
          <div key={p.id} className="inventory-card cursor-pointer" onClick={() => setViewing(p)}>
            <div className={`property-art ${TONES[i % 3]}`}><Building2 size={20} /><span>{p.zone?.toUpperCase() ?? "HYD"}</span></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[13.5px] font-bold text-[#2a3934]">{p.projectName}</div>
                {me.data?.isAdmin && <button onClick={(e) => { e.stopPropagation(); setEditing(p); }} className="text-[#a2a9a4] hover:text-[#e4512a]"><Pencil size={13} /></button>}
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#8a958e]"><MapPin size={11} /> {p.localityName} · {p.developerName}</div>
              <div className="mt-3 flex items-center justify-between text-[11.5px]">
                <span className="capitalize text-[#68746e]">{p.configuration ?? p.propertyType}</span>
                <span className="font-bold text-[#394942]">{formatINR(p.minPrice)}–{formatINR(p.maxPrice).replace("₹", "")}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[10.5px]">
                <span className={`font-semibold ${p.status === "active" ? "text-[#5d8b6d]" : "text-[#a2a9a4]"}`}>{p.status === "active" ? `${p.availableUnits ?? "—"} available` : p.status.replace("_", " ")}</span>
                <span className="flex items-center gap-1 font-bold text-[#e4512a]"><Users size={11} /> {p.matchedLeads} matched · {p.visits} visits</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <PropertyDialog prop={editing} onClose={() => setEditing(null)} />
      <MatchesDialog prop={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function MatchesDialog({ prop, onClose }: { prop: Prop | null; onClose: () => void }) {
  const q = trpc.crm.properties.matches.useQuery({ id: prop?.id ?? 0 }, { enabled: !!prop });
  const { openLead } = useDesk();
  return (
    <Dialog open={!!prop} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-[#fbfaf6] sm:max-w-[560px]">
        <div className="eyebrow">Buyers for</div>
        <DialogTitle className="font-serif text-[24px] font-semibold">{prop?.projectName}</DialogTitle>
        <p className="text-[12px] text-[#7d8982]">{prop?.description}</p>
        <div className="max-h-[420px] space-y-2 overflow-y-auto">
          {!q.data && <Loading />}
          {q.data?.length === 0 && <div className="py-8 text-center text-[12px] text-[#8a958e]">No matching leads yet.</div>}
          {q.data?.map((l) => (
            <button key={l.id} onClick={() => { onClose(); openLead(l.id); }} className="flex w-full items-center gap-3 rounded-xl border border-[#ebe8e0] bg-white px-3 py-2.5 text-left">
              <span className="mono rounded-md bg-[#e7eee8] px-1.5 py-0.5 text-[11px] font-bold text-[#2d5941]">{l.matchScore}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-bold">{l.fullName}</div>
                <div className="truncate text-[11px] text-[#8a958e]">{l.matchReason} · {l.ownerName}</div>
              </div>
              <TempBadge temperature={l.temperature} score={l.score} />
              <StatusBadge status={l.status} />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PropertyDialog({ prop, onClose }: { prop: Prop | "new" | null; onClose: () => void }) {
  const lookups = trpc.crm.lookups.useQuery();
  const refresh = useRefreshCrm();
  const save = trpc.crm.properties.upsert.useMutation({ onSuccess: () => { refresh(); onClose(); toast.success("Saved — open leads re-matched"); }, onError: (e) => toast.error(errorMessage(e)) });
  const p = prop && prop !== "new" ? prop : null;
  return (
    <Dialog open={!!prop} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-[#fbfaf6] sm:max-w-[560px]">
        <DialogTitle className="font-serif text-[24px] font-semibold">{p ? "Edit project" : "Add a project"}</DialogTitle>
        <form
          key={p?.id ?? "new"}
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const s = (k: string) => String(f.get(k) ?? "").trim();
            save.mutate({
              id: p?.id, projectName: s("projectName"), developerName: s("developerName") || null, propertyType: s("propertyType") as never, localityId: Number(s("localityId")),
              configuration: s("configuration") || null, minPrice: Number(s("minPrice")) * 1e5, maxPrice: Number(s("maxPrice")) * 1e5,
              availableUnits: s("availableUnits") ? Number(s("availableUnits")) : null, status: s("status") as never, description: s("description") || null,
            });
          }}
        >
          <Field label="Project name"><input name="projectName" required defaultValue={p?.projectName} className={inputCls} /></Field>
          <Field label="Developer"><input name="developerName" defaultValue={p?.developerName ?? ""} className={inputCls} /></Field>
          <Field label="Locality"><select name="localityId" required defaultValue={p?.localityId} className={selectCls}>{lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Type"><select name="propertyType" defaultValue={p?.propertyType ?? "apartment"} className={selectCls}>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Configuration"><input name="configuration" defaultValue={p?.configuration ?? ""} placeholder="2 & 3 BHK" className={inputCls} /></Field>
          <Field label="Available units"><input name="availableUnits" type="number" min={0} defaultValue={p?.availableUnits ?? ""} className={inputCls} /></Field>
          <Field label="Min price (₹ lakh)"><input name="minPrice" type="number" step="0.5" required defaultValue={p ? Number(p.minPrice) / 1e5 : ""} className={inputCls} /></Field>
          <Field label="Max price (₹ lakh)"><input name="maxPrice" type="number" step="0.5" required defaultValue={p ? Number(p.maxPrice) / 1e5 : ""} className={inputCls} /></Field>
          <Field label="Status"><select name="status" defaultValue={p?.status ?? "active"} className={selectCls}>{["active", "paused", "sold_out", "archived"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></Field>
          <div className="sm:col-span-2"><Field label="Description"><textarea name="description" rows={2} defaultValue={p?.description ?? ""} className={inputCls} /></Field></div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#dedbd3] bg-white px-4 text-[12px]">Cancel</button>
            <button disabled={save.isPending} className="h-9 rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white">{save.isPending ? "Saving…" : "Save project"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
