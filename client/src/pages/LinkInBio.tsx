import { Link } from "wouter";
import { MessageCircle, Phone } from "lucide-react";
import { trpc } from "@/lib/trpc";

/** Public page for the YouTube channel profile link: every live reel, one tap to WhatsApp. */
export default function LinkInBio() {
  const q = trpc.crm.public.reels.useQuery();
  const d = q.data;
  return (
    <div className="min-h-screen bg-[#243b35] px-4 py-10 text-white">
      <div className="mx-auto max-w-[480px]">
        <div className="flex items-center gap-3">
          <div className="brand-mark !bg-[#f9f4ea] !text-[#243b35]"><span>H</span></div>
          <div>
            <div className="font-serif text-[20px] font-semibold leading-none">{d?.companyName ?? "Hyderabad Realty"}</div>
            <div className="mt-1 text-[12px] text-[#b9d4be]">Homes from our YouTube reels</div>
          </div>
        </div>
        <h1 className="mt-8 font-serif text-[30px] font-semibold leading-tight">Saw a home you liked? Get the price and floor plan on WhatsApp.</h1>
        <div className="mt-6 space-y-3">
          {d?.reels.map((r) => {
            const inner = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="mono text-[11px] font-bold tracking-wider text-[#e4512a]">{r.code}</div>
                  <div className="truncate text-[14.5px] font-bold text-[#1d2b2a]">{r.title}</div>
                  <div className="truncate text-[12px] text-[#6c7872]">{[r.locality, r.configuration, r.price].filter(Boolean).join(" · ")}</div>
                </div>
                <span className="flex flex-none items-center gap-1 rounded-lg bg-[#2c7650] px-3 py-2 text-[12px] font-bold text-white"><MessageCircle size={14} /> {r.waLink ? "WhatsApp" : "Enquire"}</span>
              </>
            );
            const cls = "flex items-center gap-3 rounded-2xl bg-[#fbfaf6] p-4 shadow-lg";
            return r.waLink ? <a key={r.code} href={r.waLink} target="_blank" rel="noreferrer" className={cls}>{inner}</a> : <Link key={r.code} href={`/enquire?c=${r.code}`} className={cls}>{inner}</Link>;
          })}
          {d && d.reels.length === 0 && <div className="rounded-2xl bg-white/10 p-5 text-[13px]">New homes coming soon.</div>}
        </div>
        <Link href="/enquire?utm_source=youtube&utm_campaign=profile" className="mt-5 block rounded-2xl border border-white/30 p-4 text-center text-[13px] font-bold">Looking for something else? Tell us what you need →</Link>
        {d?.companyPhone && <div className="mt-6 flex items-center justify-center gap-2 text-[12px] text-[#b9d4be]"><Phone size={13} /> {d.companyPhone}</div>}
      </div>
    </div>
  );
}
