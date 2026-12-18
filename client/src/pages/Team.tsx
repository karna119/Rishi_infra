import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { errorMessage, useRefreshCrm, type Out } from "@/lib/crm";
import { Avatar, Field, Loading, PageHeader, inputCls, selectCls } from "@/components/crm/ui";

type Profile = Out["team"]["overview"]["profiles"][number];

export default function Team() {
  const q = trpc.crm.team.overview.useQuery();
  const me = trpc.crm.me.useQuery();
  const lookups = trpc.crm.lookups.useQuery();
  const refresh = useRefreshCrm();
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const setRouting = trpc.crm.team.setRouting.useMutation({ onSuccess: () => { refresh(); toast.success("Routing updated"); }, onError });
  const removeRouting = trpc.crm.team.removeRouting.useMutation({ onSuccess: refresh, onError });
  if (!q.data) return <Loading />;
  const admin = !!me.data?.isAdmin;

  return (
    <div>
      <PageHeader
        eyebrow="Team & routing"
        title="Who gets which lead"
        subtitle="New leads go to the locality specialist first (lowest priority number wins). Round-robin rotates within a tier, least-loaded picks the agent with the fewest open leads, and nobody is given more than their capacity. Missed first-response SLAs escalate to the next agent."
        actions={admin && <button onClick={() => setEditing("new")} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#243b35] px-3.5 text-[12px] font-bold text-white"><Plus size={15} /> Add agent</button>}
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {q.data.profiles.map((p) => {
          const pct = Math.min(100, Math.round((p.openLeads / p.maxOpenLeads) * 100));
          return (
            <div key={p.id} className={`panel p-4 ${p.isActive ? "" : "opacity-60"}`}>
              <div className="flex items-start gap-3">
                <Avatar name={p.displayName} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[14px] font-bold">{p.displayName} {p.role === "admin" && <span className="chip bg-[#e7eee8] text-[#2d5941]">admin</span>} {!p.isActive && <span className="chip bg-[#f1efeb] text-[#8a8379]">paused</span>} {p.hasCredentials && <span className="chip bg-[#eef2f5] text-[#456891]">login ready</span>}</div>
                  <div className="text-[11.5px] text-[#8a958e]">{p.designation ?? "Advisor"} · {p.phone ?? "no phone"}</div>
                </div>
                {admin && <button onClick={() => setEditing(p)} className="text-[#a2a9a4] hover:text-[#e4512a]"><Pencil size={14} /></button>}
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center">
                {[["Open", p.openLeads], ["Hot", p.hotLeads], ["Won", p.won], ["Overdue", p.overdueTasks]].map(([k, v]) => (
                  <div key={k as string} className="rounded-lg bg-[#f6f5f0] py-2"><div className={`font-serif text-[18px] font-semibold ${k === "Overdue" && Number(v) > 0 ? "text-[#c4441f]" : ""}`}>{v}</div><div className="text-[10px] uppercase tracking-wider text-[#8a958e]">{k}</div></div>
                ))}
              </div>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-[10.5px] text-[#8a958e]"><span>Capacity</span><span>{p.openLeads}/{p.maxOpenLeads}</span></div>
                <div className="h-1.5 rounded-full bg-[#eff0ec]"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct > 90 ? "#e4512a" : "#74af8c" }} /></div>
              </div>
              <div className="mt-3 text-[11px] text-[#6c7872]">Median first response: <strong>{p.medianFirstResponseMin ?? "—"} min</strong></div>
              <div className="mt-1 truncate text-[11px] text-[#8a958e]">{p.localities.length ? p.localities.join(", ") : "Overflow pool (no locality rules)"}</div>
            </div>
          );
        })}
      </div>

      <h2 className="mb-3 mt-10 font-serif text-[22px] font-semibold">Locality routing rules</h2>
      {admin && (
        <form
          className="panel mb-3 grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_.6fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setRouting.mutate({ localityId: Number(f.get("localityId")), salesProfileId: Number(f.get("profileId")), priority: Number(f.get("priority")), routingMode: f.get("mode") as never, isActive: true });
          }}
        >
          <select name="localityId" className={selectCls} required>{lookups.data?.localities.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select name="profileId" className={selectCls} required>{lookups.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <select name="priority" className={selectCls} defaultValue="1">{[1, 2, 3].map((n) => <option key={n} value={n}>Priority {n}</option>)}</select>
          <select name="mode" className={selectCls} defaultValue="least_loaded"><option value="least_loaded">Least loaded</option><option value="round_robin">Round robin</option><option value="direct">Direct</option></select>
          <button className="h-[38px] rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white">Add rule</button>
        </form>
      )}
      <div className="panel divide-y divide-[#f0eee8]">
        {q.data.routing.map((r) => (
          <div key={r.id} className={`flex flex-wrap items-center gap-3 px-5 py-2.5 text-[12.5px] ${r.isActive ? "" : "opacity-50"}`}>
            <span className="w-[160px] font-bold">{r.localityName}</span>
            <span className="w-[150px]">{r.agentName}</span>
            <span className="chip bg-[#eef2f5] text-[#54636c]">P{r.priority}</span>
            <span className="chip bg-[#e7eee8] text-[#2d5941]">{r.routingMode.replace("_", " ")}</span>
            <span className="flex-1 text-right text-[11px] text-[#8a958e]">{r.assignedCount} routed</span>
            {admin && (
              <>
                <button onClick={() => setRouting.mutate({ id: r.id, localityId: r.localityId, salesProfileId: r.salesProfileId, priority: r.priority, routingMode: r.routingMode, isActive: !r.isActive })} className="text-[11px] font-bold text-[#6c7872]">{r.isActive ? "Pause" : "Resume"}</button>
                <button onClick={() => removeRouting.mutate({ id: r.id })} className="text-[#b9bfb9] hover:text-[#b34d39]"><Trash2 size={14} /></button>
              </>
            )}
          </div>
        ))}
        {q.data.routing.length === 0 && <div className="px-5 py-8 text-center text-[12px] text-[#8a958e]">No locality rules — every lead goes to the least-loaded agent.</div>}
      </div>
      <AgentDialog agent={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function AgentDialog({ agent, onClose }: { agent: Profile | "new" | null; onClose: () => void }) {
  const refresh = useRefreshCrm();
  const save = trpc.crm.team.upsertProfile.useMutation({ onSuccess: () => { refresh(); onClose(); toast.success("Agent saved"); }, onError: (e) => toast.error(errorMessage(e)) });
  const a = agent && agent !== "new" ? agent : null;
  return (
    <Dialog open={!!agent} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="bg-[#fbfaf6] sm:max-w-[480px]">
        <DialogTitle className="font-serif text-[22px] font-semibold">{a ? "Edit agent" : "Add an agent"}</DialogTitle>
        <form
          key={a?.id ?? "new"}
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const pwd = String(f.get("password") || "").trim();
            save.mutate({
              id: a?.id,
              displayName: String(f.get("name")),
              phone: String(f.get("phone") || "") || null,
              email: String(f.get("email") || ""),
              designation: String(f.get("designation") || "") || null,
              maxOpenLeads: Number(f.get("max")),
              isActive: f.get("active") === "on",
              role: String(f.get("role") || "user") as "user" | "admin",
              password: pwd || undefined,
            });
          }}
        >
          <Field label="Name"><input name="name" required defaultValue={a?.displayName} className={inputCls} /></Field>
          <Field label="Designation"><input name="designation" defaultValue={a?.designation ?? ""} className={inputCls} /></Field>
          <Field label="Phone (shown to buyers)"><input name="phone" defaultValue={a?.phone ?? ""} className={inputCls} /></Field>
          <Field label="Login email"><input name="email" type="email" required={!a} defaultValue={a?.email ?? ""} className={inputCls} /></Field>
          <Field label={a ? "New password (optional)" : "Console password"}>
            <input name="password" type="password" minLength={6} required={!a} placeholder={a ? "Leave blank to keep current" : "Min 6 characters"} className={inputCls} />
          </Field>
          <Field label="Console role">
            <select name="role" defaultValue={a?.role ?? "user"} className={selectCls}>
              <option value="user">Agent (Agent Console)</option>
              <option value="admin">Admin (Admin Console)</option>
            </select>
          </Field>
          <Field label="Max open leads"><input name="max" type="number" min={1} defaultValue={a?.maxOpenLeads ?? 40} className={inputCls} /></Field>
          <label className="mt-6 flex items-center gap-2 text-[12px]"><input type="checkbox" name="active" defaultChecked={a?.isActive ?? true} className="accent-[#2c7650]" /> Receiving new leads</label>
          <p className="text-[11px] text-[#8a958e] sm:col-span-2">Agents sign in at <strong>/agent/login</strong>; Admins sign in at <strong>/admin/login</strong>.</p>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#dedbd3] bg-white px-4 text-[12px]">Cancel</button>
            <button className="h-9 rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white">Save</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
