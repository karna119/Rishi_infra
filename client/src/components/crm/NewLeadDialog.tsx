import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LEAD_TYPES, PROPERTY_TYPES, TIMELINES, TIMELINE_LABEL } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { errorMessage, useRefreshCrm } from "@/lib/crm";
import { Field, inputCls, selectCls } from "./ui";

export default function NewLeadDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; onCreated: (id: number, duplicate: boolean) => void }) {
  const lookups = trpc.crm.lookups.useQuery(undefined, { enabled: open });
  const refresh = useRefreshCrm();
  const [consent, setConsent] = useState(true);
  const create = trpc.crm.leads.create.useMutation({
    onSuccess: (res) => { refresh(); onOpenChange(false); onCreated(res.lead.id, res.duplicate); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "").trim();
    const n = (k: string) => (s(k) ? Number(s(k)) : null);
    create.mutate({
      fullName: s("fullName"),
      phone: s("phone"),
      email: s("email") || null,
      sourceId: n("sourceId"),
      localityId: n("localityId"),
      budgetText: s("budget") || null,
      configuration: s("configuration") || null,
      propertyType: (s("propertyType") || null) as never,
      purchaseTimeline: (s("timeline") || "unknown") as never,
      leadType: (s("leadType") || "buyer") as never,
      notes: s("notes") || null,
      assignedTo: n("assignedTo"),
      consentToContact: consent,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto bg-[#fbfaf6] sm:max-w-[620px]">
        <div>
          <div className="eyebrow">New enquiry</div>
          <DialogTitle className="mt-1 font-serif text-[26px] font-semibold">Add a lead</DialogTitle>
          <p className="mt-1 text-[12px] text-[#7d8982]">Capture the essentials — routing, inventory matching, the welcome message and the first-call task happen automatically.</p>
        </div>
        <form onSubmit={submit} className="mt-2 grid gap-4 sm:grid-cols-2">
          <Field label="Buyer name"><input name="fullName" required placeholder="e.g. Kavya Rao" className={inputCls} /></Field>
          <Field label="Mobile"><input name="phone" required placeholder="98480 12345" inputMode="tel" className={inputCls} /></Field>
          <Field label="Email (optional)"><input name="email" type="email" placeholder="name@example.com" className={inputCls} /></Field>
          <Field label="Source">
            <select name="sourceId" className={selectCls} defaultValue="">
              <option value="">Select source</option>
              {lookups.data?.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Preferred locality">
            <select name="localityId" className={selectCls} defaultValue="">
              <option value="">Not sure yet</option>
              {lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
          <Field label="Budget" hint="Write it naturally: 95 L, 1.2 Cr, 80–95 L"><input name="budget" placeholder="e.g. 1.2 Cr" className={inputCls} /></Field>
          <Field label="Configuration"><input name="configuration" placeholder="e.g. 3 BHK" className={inputCls} /></Field>
          <Field label="Property type">
            <select name="propertyType" className={selectCls} defaultValue="apartment">
              <option value="">Any</option>
              {PROPERTY_TYPES.map((t) => <option key={t} value={t} className="capitalize">{t}</option>)}
            </select>
          </Field>
          <Field label="Buying timeline">
            <select name="timeline" className={selectCls} defaultValue="unknown">
              {TIMELINES.map((t) => <option key={t} value={t}>{TIMELINE_LABEL[t]}</option>)}
            </select>
          </Field>
          <Field label="Lead type">
            <select name="leadType" className={selectCls} defaultValue="buyer">
              {LEAD_TYPES.map((t) => <option key={t} value={t} className="capitalize">{t}</option>)}
            </select>
          </Field>
          <Field label="Owner">
            <select name="assignedTo" className={selectCls} defaultValue="">
              <option value="">Auto-route (locality + capacity)</option>
              {lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes"><textarea name="notes" rows={2} placeholder="What did they ask for?" className={inputCls} /></Field>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-[#5d6a63] sm:col-span-2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="accent-[#e4512a]" />
            Buyer agreed to be contacted on WhatsApp, SMS and email
          </label>
          <div className="flex items-center justify-between gap-2 sm:col-span-2">
            <span className="flex items-center gap-1.5 text-[11px] text-[#5d8b6d]"><Sparkles size={13} /> Duplicate numbers are merged automatically</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => onOpenChange(false)} className="h-9 rounded-lg border border-[#dedbd3] bg-white px-4 text-[12px] font-semibold">Cancel</button>
              <button disabled={create.isPending} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white hover:bg-[#c94322] disabled:opacity-60">
                <Plus size={15} /> {create.isPending ? "Adding…" : "Add to pipeline"}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
