import { useState } from "react";
import { CheckCircle2, Phone } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Field, inputCls, selectCls } from "@/components/crm/ui";

/** Public enquiry form: no login, rate-limited, feeds the same automation as every other source. */
export default function Enquire() {
  const params = new URLSearchParams(window.location.search);
  const embed = params.get("embed") === "1";
  const opts = trpc.crm.public.options.useQuery();
  const [done, setDone] = useState<string | null>(null);
  const submit = trpc.crm.public.enquire.useMutation({ onSuccess: (r) => setDone(r.reference) });

  const body = done ? (
    <div className="py-10 text-center">
      <CheckCircle2 size={44} className="mx-auto text-[#2c7650]" />
      <h2 className="mt-4 font-serif text-[26px] font-semibold">Thank you — we'll call you shortly.</h2>
      <p className="mt-2 text-[13px] text-[#6c7872]">A property advisor has been assigned and will reach you within working hours. Check WhatsApp for a few options that fit your budget.</p>
      <p className="mono mt-4 text-[11px] text-[#9aa19c]">Reference {done}</p>
    </div>
  ) : (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const g = (k: string) => String(f.get(k) ?? "").trim();
        submit.mutate({
          fullName: g("name"), phone: g("phone"), email: g("email"), locality: g("locality") || undefined, budget: g("budget") || undefined,
          configuration: g("bhk") || undefined, timeline: g("timeline") || undefined, message: g("message") || undefined, consent: true,
          website: g("website") || undefined, utmSource: params.get("utm_source") ?? undefined, utmCampaign: params.get("utm_campaign") ?? undefined, ref: params.get("ref") ?? undefined,
        });
      }}
    >
      <Field label="Your name"><input name="name" required minLength={2} className={inputCls} autoComplete="name" /></Field>
      <Field label="Mobile number"><input name="phone" required inputMode="tel" className={inputCls} autoComplete="tel" placeholder="98480 12345" /></Field>
      <Field label="Email (optional)"><input name="email" type="email" className={inputCls} autoComplete="email" /></Field>
      <Field label="Preferred locality">
        <select name="locality" className={selectCls} defaultValue="">
          <option value="">Anywhere in Hyderabad</option>
          {opts.data?.localities.map((l) => <option key={l}>{l}</option>)}
        </select>
      </Field>
      <Field label="Budget">
        <select name="budget" className={selectCls} defaultValue="">
          <option value="">Prefer not to say</option>
          {["Under 60 L", "60-80 L", "80 L - 1 Cr", "1-1.5 Cr", "1.5-2 Cr", "2-3 Cr", "3-5 Cr", "5 Cr+"].map((b) => <option key={b}>{b}</option>)}
        </select>
      </Field>
      <Field label="Looking for">
        <select name="bhk" className={selectCls} defaultValue="">
          <option value="">Not sure</option>
          {["1 BHK", "2 BHK", "3 BHK", "4 BHK", "Villa", "Plot", "Office space"].map((b) => <option key={b}>{b}</option>)}
        </select>
      </Field>
      <Field label="When are you planning to buy?">
        <select name="timeline" className={selectCls} defaultValue="">
          <option value="">Just exploring</option>
          <option>Immediately</option><option>Within 30 days</option><option>1-3 months</option><option>3-6 months</option><option>6 months+</option>
        </select>
      </Field>
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <div className="sm:col-span-2"><Field label="Anything else?"><textarea name="message" rows={2} className={inputCls} placeholder="e.g. east-facing, near a school, ready to move" /></Field></div>
      <p className="text-[11px] leading-relaxed text-[#8a958e] sm:col-span-2">By submitting, you agree to be contacted by {opts.data?.companyName ?? "us"} on phone, WhatsApp, SMS or email about your enquiry. Reply STOP on WhatsApp at any time to opt out.</p>
      {submit.error && <div className="text-[12px] text-[#b34d39] sm:col-span-2">{submit.error.message}</div>}
      <button disabled={submit.isPending} className="h-11 rounded-xl bg-[#e4512a] text-[13px] font-bold text-white hover:bg-[#c94322] disabled:opacity-60 sm:col-span-2">{submit.isPending ? "Sending…" : "Get matching options"}</button>
    </form>
  );

  if (embed) return <div className="bg-[#fbfaf6] p-5">{body}</div>;
  return (
    <div className="min-h-screen bg-[#f3f2ed] px-4 py-10">
      <div className="mx-auto max-w-[620px]">
        <div className="mb-6 flex items-center gap-3">
          <div className="brand-mark"><span>H</span></div>
          <div>
            <div className="font-serif text-[18px] font-semibold leading-none">{opts.data?.companyName ?? "Hyderabad Realty"}</div>
            <div className="mt-1 text-[11px] font-semibold uppercase tracking-[.17em] text-[#76817d]">Homes across Hyderabad</div>
          </div>
        </div>
        <div className="rounded-2xl border border-[#e5e2da] bg-[#fbfaf6] p-6 shadow-[0_20px_50px_rgba(43,54,45,.08)] md:p-8">
          {!done && (
            <>
              <h1 className="font-serif text-[30px] font-semibold leading-tight tracking-[-.02em]">Find your next home in Hyderabad</h1>
              <p className="mb-6 mt-2 text-[13px] text-[#6c7872]">Tell us what you're looking for. An advisor who knows the locality will call you — usually within 30 minutes during working hours.</p>
            </>
          )}
          {body}
        </div>
        {opts.data?.companyPhone && <a href={`tel:${opts.data.companyPhone.replace(/\s/g, "")}`} className="mt-5 flex items-center justify-center gap-2 text-[12px] text-[#6c7872]"><Phone size={13} /> Prefer to talk? {opts.data.companyPhone}</a>}
      </div>
    </div>
  );
}
