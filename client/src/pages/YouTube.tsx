import { useState } from "react";
import { Check, Clapperboard, Copy, MessageCircle, Play, Plus, X, Youtube } from "lucide-react";
import ReelMaker from "@/components/crm/ReelMaker";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import { errorMessage, useRefreshCrm } from "@/lib/crm";
import { Field, Loading, PageHeader, inputCls, relative, selectCls } from "@/components/crm/ui";

function copy(v: string) {
  navigator.clipboard.writeText(v).then(() => toast.success("Copied"), () => toast("Select and copy the text"));
}

export default function YouTubePage() {
  const q = trpc.crm.youtube.overview.useQuery();
  const lookups = trpc.crm.lookups.useQuery();
  const me = trpc.crm.me.useQuery();
  const refresh = useRefreshCrm();
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const saveReel = trpc.crm.youtube.saveReel.useMutation({ onSuccess: (r) => { refresh(); toast.success(`Reel code ${r.code} ready — put it on screen`); }, onError });
  const saveSettings = trpc.crm.youtube.saveSettings.useMutation({ onSuccess: () => { refresh(); toast.success("Saved"); }, onError });
  const [making, setMaking] = useState<string | null>(null);
  const sync = trpc.crm.youtube.runCommentSync.useMutation({ onSuccess: (r) => { refresh(); toast.success(`Checked ${r.checked} comments · ${r.leads} leads · ${r.replies} replies`); }, onError });
  if (!q.data) return <Loading />;
  const d = q.data;
  const admin = !!me.data?.isAdmin;
  const origin = window.location.origin;
  const wa = d.companyWhatsApp || "your WhatsApp number";

  return (
    <div>
      <PageHeader
        eyebrow="Lead source"
        title={<span className="flex items-center gap-3"><Youtube size={30} className="text-[#e4512a]" /> YouTube reels</span>}
        subtitle="Links in Shorts descriptions and comments can't be clicked, so each reel gets a short code to show on screen. Viewers who WhatsApp the code, use your profile link, or comment a number become leads tagged to that reel, with its project already shortlisted."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        {[["Leads from reels", d.totals.leads], ["Site visits", d.totals.visits], ["Deals won", d.totals.won]].map(([k, v]) => (
          <div key={k as string} className="kpi-card forest !min-h-0"><div className="eyebrow !text-current !opacity-70">{k}</div><div className="mt-2 font-serif text-[28px] font-semibold">{v}</div></div>
        ))}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Add a reel</h2>
          <p className="text-[11.5px] text-[#8a958e]">Do this before you post. You get a code, and a ready-made 30-second video with it built in.</p>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              saveReel.mutate({ title: String(f.get("title")), propertyId: f.get("propertyId") ? Number(f.get("propertyId")) : null, videoUrl: String(f.get("videoUrl") || "") || null, active: true });
              e.currentTarget.reset();
            }}
          >
            <Field label="Reel title"><input name="title" required placeholder="e.g. 4 BHK sky villa walkthrough, Kokapet" className={inputCls} /></Field>
            <Field label="Project shown">
              <select name="propertyId" className={selectCls} defaultValue="">
                <option value="">General / market update</option>
                {lookups.data?.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <div className="sm:col-span-2"><Field label="YouTube link (add after posting — needed for comment autopilot)"><input name="videoUrl" placeholder="https://youtube.com/shorts/…" className={inputCls} /></Field></div>
            <div className="flex justify-end sm:col-span-2">
              <button disabled={!admin || saveReel.isPending} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#e4512a] px-4 text-[12px] font-bold text-white disabled:opacity-50"><Plus size={15} /> Create reel code</button>
            </div>
          </form>
        </section>

        <section className="panel space-y-3 p-5">
          <h2 className="font-serif text-[19px] font-semibold">One-time setup</h2>
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); saveSettings.mutate({ companyWhatsApp: String(new FormData(e.currentTarget).get("wa") || "") }); }}>
            <div className="flex-1"><Field label="WhatsApp number viewers message"><input name="wa" defaultValue={d.companyWhatsApp} placeholder="+91 98480 00000" disabled={!admin} className={inputCls} /></Field></div>
            {admin && <button className="h-[38px] rounded-lg bg-[#243b35] px-4 text-[12px] font-bold text-white">Save</button>}
          </form>
          <div className="text-[11.5px] text-[#6c7872]">
            <strong className="text-[#2a3934]">Channel profile link</strong> (YouTube Studio → Customisation → Links). It's the one clickable link on Shorts viewers' path and lists all your live reels:
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-[#e1e2dc] bg-[#fbfaf6] px-3 py-2"><code className="mono flex-1 truncate text-[11px]">{origin}/yt</code><button onClick={() => copy(`${origin}/yt`)}><Copy size={14} className="text-[#8a958e]" /></button></div>
          <div className="rounded-xl border border-[#ebe8e0] p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[12.5px] font-bold">
                <span className={`flex h-5 w-5 items-center justify-center rounded-full ${d.commentsConnected ? "bg-[#dff3e8] text-[#24724e]" : "bg-[#f1efeb] text-[#a2a9a4]"}`}>{d.commentsConnected ? <Check size={12} /> : <X size={12} />}</span>
                Comment autopilot
              </div>
              {admin && d.commentsConnected && <button onClick={() => sync.mutate()} className="flex items-center gap-1 text-[11px] font-bold text-[#e4512a]"><Play size={12} /> Check now</button>}
            </div>
            <p className="mt-1 text-[11.5px] text-[#6c7872]">Every 5 minutes: comments with a phone number become leads (and get a "we'll call you" reply); questions like "price?" get a reply with the reel's code.</p>
            {!d.commentsConnected && <p className="mono mt-1 text-[10.5px] text-[#9aa19c]">Needs YOUTUBE_CLIENT_ID · YOUTUBE_CLIENT_SECRET · YOUTUBE_REFRESH_TOKEN (· YOUTUBE_CHANNEL_ID)</p>}
            <label className="mt-2 flex items-center gap-2 text-[12px]"><Switch checked={d.autoReply} disabled={!admin} onCheckedChange={(v) => saveSettings.mutate({ youtubeAutoReply: v })} className="data-[state=checked]:bg-[#2c7650]" /> Auto-reply to comments</label>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); saveSettings.mutate({ youtubeReplyText: String(new FormData(e.currentTarget).get("t")) }); }}>
              <input name="t" defaultValue={d.replyText} disabled={!admin} className={`${inputCls} flex-1 !text-[11.5px]`} />
              {admin && <button className="rounded-lg border border-[#dedbd3] px-3 text-[11.5px] font-semibold">Save</button>}
            </form>
          </div>
        </section>
      </div>

      <h2 className="mb-3 mt-8 font-serif text-[22px] font-semibold">Your reels</h2>
      {d.reels.length === 0 && <div className="panel p-8 text-center text-[12.5px] text-[#8a958e]">No reels yet. Create a code above before you post your next Short.</div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {d.reels.map((r) => {
          const onScreen = `WhatsApp “${r.code}” to ${wa}`;
          const pinned = `Price & floor plans: WhatsApp ${r.code} to ${wa} — or tap the link on our channel page.`;
          return (
            <div key={r.code} className={`panel p-4 ${r.active ? "" : "opacity-55"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="mono inline-block rounded-md bg-[#243b35] px-2 py-0.5 text-[15px] font-bold tracking-wider text-white">{r.code}</div>
                  <div className="mt-1.5 truncate text-[13.5px] font-bold">{r.title}</div>
                  <div className="text-[11.5px] text-[#8a958e]">{r.projectName ?? "General"}{r.videoUrl ? " · linked to video" : " · add the video link for comment autopilot"}</div>
                </div>
                {admin && <Switch checked={r.active} onCheckedChange={(v) => saveReel.mutate({ code: r.code, title: r.title, propertyId: r.propertyId, videoUrl: r.videoUrl, active: v })} className="data-[state=checked]:bg-[#2c7650]" />}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                {[["Leads", r.leads], ["Hot", r.hot], ["Visits", r.visits], ["Won", r.won]].map(([k, v]) => (
                  <div key={k as string} className="rounded-lg bg-[#f6f5f0] py-1.5"><div className="font-serif text-[17px] font-semibold">{v}</div><div className="text-[9.5px] uppercase tracking-wider text-[#8a958e]">{k}</div></div>
                ))}
              </div>
              <div className="mt-1.5 text-right text-[10.5px] text-[#9aa19c]">{r.lastLeadAt ? `Last lead ${relative(r.lastLeadAt)}` : "No leads yet"}</div>
              <div className="mt-2 space-y-1.5 text-[11.5px]">
                {[["On screen", onScreen], ["Pinned comment", pinned], ["Short link", `${origin}/go/${r.code}`]].map(([label, value]) => (
                  <div key={label} className="flex items-center gap-2 rounded-lg border border-[#ebe8e0] bg-[#fdfcf9] px-2.5 py-1.5">
                    <span className="w-[105px] flex-none text-[10.5px] font-bold uppercase tracking-wide text-[#8a958e]">{label}</span>
                    <span className="min-w-0 flex-1 truncate">{value}</span>
                    <button onClick={() => copy(value)}><Copy size={13} className="text-[#8a958e]" /></button>
                  </div>
                ))}
              </div>
              <button onClick={() => setMaking(r.code)} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#243b35] text-[12px] font-bold text-white"><Clapperboard size={15} /> Make the video</button>
              {r.waLink && <a href={r.waLink} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#2c7650]"><MessageCircle size={13} /> Test the WhatsApp link</a>}
            </div>
          );
        })}
      </div>
      <ReelMaker reel={d.reels.find((r) => r.code === making) ?? null} companyName={d.companyName} whatsapp={d.companyWhatsApp} onClose={() => setMaking(null)} />
    </div>
  );
}
