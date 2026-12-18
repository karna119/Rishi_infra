import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, Briefcase, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Loading } from "@/components/crm/ui";

export default function ConsolePortal() {
  const [, navigate] = useLocation();
  const session = trpc.crm.auth.session.useQuery();

  useEffect(() => {
    if (session.data?.authenticated) {
      navigate(session.data.consoleType === "admin" ? "/admin" : "/agent", { replace: true });
    }
  }, [session.data, navigate]);

  if (session.isLoading || session.data?.authenticated) {
    return (
      <div className="min-h-screen bg-[#f8f7f3] px-4 py-16">
        <Loading label="Opening workspace" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f7f3] px-4 py-12 text-[#1d2b2a] md:px-8">
      <div className="mx-auto max-w-[920px]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="brand-mark"><span>H</span></div>
            <div>
              <div className="font-serif text-[18px] font-semibold leading-none">Hyderabad</div>
              <div className="mt-1 text-[11px] font-semibold uppercase tracking-[.17em] text-[#76817d]">Realty Leads</div>
            </div>
          </div>
          <Link href="/enquire" className="text-[12px] font-bold text-[#e4512a] hover:underline">
            Buyer enquiry form →
          </Link>
        </div>

        <div className="mt-14">
          <div className="eyebrow">Operations & sales desk</div>
          <h1 className="mt-2 font-serif text-[40px] font-semibold leading-[1.08] tracking-[-.035em] text-[#1c2c2a]">
            Choose your <em className="font-normal text-[#e4512a]">console.</em>
          </h1>
          <p className="mt-3 max-w-[540px] text-[14px] leading-relaxed text-[#6c7872]">
            Admin and Agent consoles are separated with role-verified credentials. Sign in to the console assigned to your account.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <Link
            href="/admin/login"
            className="group flex flex-col justify-between rounded-2xl border border-[#e1ded6] bg-[#243b35] p-7 text-white shadow-[0_14px_34px_rgba(29,43,42,.08)] transition hover:-translate-y-0.5"
          >
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[.16em] text-[#b9d4be]">
                <ShieldCheck size={14} /> Admin Console
              </div>
              <h2 className="mt-5 font-serif text-[28px] font-semibold leading-tight">Desk & Operations Control</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-[#c9d6d0]">
                Full pipeline oversight, team & agent credential management, locality routing rules, automation playbooks, inventory, and system settings.
              </p>
            </div>
            <div className="mt-8 flex items-center gap-2 text-[13px] font-bold text-[#f7a88f] group-hover:gap-3 transition-all">
              Sign in as Admin <ArrowRight size={15} />
            </div>
          </Link>

          <Link
            href="/agent/login"
            className="group flex flex-col justify-between rounded-2xl border border-[#e1ded6] bg-white p-7 text-[#1d2b2a] shadow-[0_14px_34px_rgba(29,43,42,.04)] transition hover:-translate-y-0.5 hover:border-[#e4512a]"
          >
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-[#e7eee8] px-3 py-1 text-[10.5px] font-bold uppercase tracking-[.16em] text-[#2d5941]">
                <Briefcase size={14} /> Agent Console
              </div>
              <h2 className="mt-5 font-serif text-[28px] font-semibold leading-tight">Advisor Sales Desk</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-[#6c7872]">
                Work your assigned leads, overdue follow-ups, site visit schedules, matched Hyderabad properties, and buyer WhatsApp/email outreach.
              </p>
            </div>
            <div className="mt-8 flex items-center gap-2 text-[13px] font-bold text-[#e4512a] group-hover:gap-3 transition-all">
              Sign in as Agent <ArrowRight size={15} />
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
