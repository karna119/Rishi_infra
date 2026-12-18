import { Link } from "wouter";
import { ArrowUpRight, Bot, CalendarDays, CircleDollarSign, Flame, Timer, Users } from "lucide-react";
import { STATUS_LABEL, formatBudgetRange, formatINR, type LeadStatus } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { useDesk } from "@/lib/crm";
import { Avatar, Loading, STATUS_COLOR, StatusBadge, TempBadge, dueLabel, fmtDateTime, relative } from "@/components/crm/ui";

function greeting() {
  const h = Number(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function Overview() {
  const me = trpc.crm.me.useQuery();
  const q = trpc.crm.dashboard.useQuery(undefined, { refetchInterval: 60_000 });
  const { openLead, basePath, consoleType } = useDesk();
  const isAdminConsole = consoleType === "admin";
  if (!q.data) return <Loading label="Loading your desk" />;
  const { kpis, pipeline, priorityLeads, upcomingVisits, automationFeed, localities } = q.data;
  const open = pipeline.filter((p) => !["won", "lost"].includes(p.status));
  const maxCount = Math.max(1, ...pipeline.map((p) => p.count));
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div>
      <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <div className="eyebrow">{today}</div>
          <h1 className="mt-2 font-serif text-[38px] font-semibold tracking-[-.035em] text-[#1c2c2a]">
            {greeting()}, <em className="font-normal text-[#e4512a]">{me.data?.name.split(" ")[0] ?? "there"}.</em>
          </h1>
          <p className="mt-2 text-[14px] text-[#74807a]">
            {kpis.overdueFollowUps > 0 ? <><strong className="text-[#c4441f]">{kpis.overdueFollowUps} overdue</strong> and </> : null}
            <strong>{kpis.dueToday}</strong> follow-ups due today. Turn today's enquiries into tomorrow's visits.
          </p>
        </div>
        {isAdminConsole ? (
          <Link href={`${basePath}/automations`} className="flex items-center gap-2 rounded-xl border border-[#e3e2dc] bg-white px-3 py-2 text-[12px] text-[#66716c]">
            <span className="h-2 w-2 rounded-full bg-[#4ca66d] shadow-[0_0_0_4px_#e5f3e9]" /> Autopilot running · {kpis.automationsLast7d} actions this week
          </Link>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-[#e3e2dc] bg-white px-3 py-2 text-[12px] text-[#66716c]">
            <span className="h-2 w-2 rounded-full bg-[#4ca66d] shadow-[0_0_0_4px_#e5f3e9]" /> Autopilot active · {kpis.automationsLast7d} actions this week
          </div>
        )}
      </div>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Users} label="Active leads" value={String(kpis.activeLeads)} detail={`+${kpis.newThisWeek} this week`} tone="forest" />
        <Kpi icon={Flame} label="Hot opportunities" value={String(kpis.hotLeads)} detail={`${formatINR(kpis.hotPipelineValue)} pipeline`} tone="orange" />
        <Kpi icon={CalendarDays} label="Upcoming visits" value={String(kpis.upcomingVisits)} detail={kpis.nextVisitAt ? `Next: ${dueLabel(kpis.nextVisitAt)}` : "None booked"} tone="blue" />
        <Kpi icon={CircleDollarSign} label="Won this month" value={formatINR(kpis.wonThisMonthValue)} detail={`${kpis.wonThisMonthCount} deal${kpis.wonThisMonthCount === 1 ? "" : "s"}`} tone="sand" />
      </section>

      <section className="panel mt-8 p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="eyebrow">Conversion flow</div>
            <h2 className="mt-1 font-serif text-[21px] font-semibold">Your pipeline at a glance</h2>
          </div>
          <div className="flex items-center gap-5 text-[12px] text-[#6c7872]">
            <span className="flex items-center gap-1.5"><Timer size={14} className="text-[#5d8b6d]" /> Median first response <strong className="text-[#253532]">{kpis.medianFirstResponseMin ?? "—"} min</strong></span>
            <Link href={`${basePath}/pipeline`} className="flex items-center gap-1 font-bold text-[#e4512a]">Open pipeline <ArrowUpRight size={14} /></Link>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4 xl:grid-cols-8">
          {pipeline.map((p) => (
            <Link key={p.status} href={`${basePath}/leads?status=${p.status}`} className="block">
              <div className="mb-2 flex items-center justify-between text-[11px] text-[#77827c]">
                <span>{STATUS_LABEL[p.status as LeadStatus]}</span>
                <strong className="text-[#253532]">{p.count}</strong>
              </div>
              <div className="h-2 rounded-full bg-[#eff0ec]"><div className="h-full rounded-full" style={{ width: `${Math.max(6, (p.count / maxCount) * 100)}%`, background: STATUS_COLOR[p.status] }} /></div>
              <div className="mt-1.5 text-[10.5px] text-[#9aa19c]">{formatINR(p.value)}</div>
            </Link>
          ))}
        </div>
        <div className="mt-4 text-[11px] text-[#9aa19c]">Open pipeline value {formatINR(open.reduce((s, p) => s + p.value, 0))}</div>
      </section>

      <section className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <div className="eyebrow">Sales desk</div>
              <h2 className="mt-1 font-serif text-[25px] font-semibold">Priority leads</h2>
            </div>
            <Link href={`${basePath}/leads`} className="text-[11.5px] font-bold text-[#e4512a]">View all leads →</Link>
          </div>
          <div className="panel overflow-hidden">
            {priorityLeads.map((l) => (
              <button key={l.id} onClick={() => openLead(l.id)} className={`lead-row grid w-full grid-cols-[1fr_auto] items-center gap-3 px-5 py-3.5 text-left md:grid-cols-[1.5fr_.8fr_.9fr_1.2fr] ${l.temperature === "hot" ? "hot-rail" : ""}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={l.fullName} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 truncate text-[13px] font-bold text-[#253531]">{l.fullName} <TempBadge temperature={l.temperature} score={l.score} /></div>
                    <div className="mt-0.5 truncate text-[11px] text-[#8a958e]">{l.localityName ?? "Any locality"} · {l.sourceName} · {l.ownerName ?? "Unassigned"}</div>
                  </div>
                </div>
                <div className="hidden text-[12px] font-bold text-[#33433d] md:block">{formatBudgetRange(l.minBudget, l.maxBudget)}</div>
                <div className="hidden md:block"><StatusBadge status={l.status} /></div>
                <div className="min-w-0 text-right md:text-left">
                  <div className="truncate text-[11.5px] font-semibold text-[#45544d]">{l.nextAction}</div>
                  <div className={`text-[11px] ${l.isOverdue ? "font-bold text-[#c4441f]" : "text-[#8a958e]"}`}>{dueLabel(l.nextFollowUpAt)}</div>
                </div>
              </button>
            ))}
            {priorityLeads.length === 0 && <div className="px-5 py-12 text-center text-[13px] text-[#7f8983]">No open leads. Share your enquiry form to start capturing.</div>}
          </div>

          <div className="mb-4 mt-10 flex items-end justify-between">
            <div>
              <div className="eyebrow">Autopilot</div>
              <h2 className="mt-1 font-serif text-[25px] font-semibold">What the system did for you</h2>
            </div>
            {isAdminConsole && <Link href={`${basePath}/automations`} className="text-[11.5px] font-bold text-[#e4512a]">Full log →</Link>}
          </div>
          <div className="panel divide-y divide-[#f0eee8]">
            {automationFeed.map((a) => (
              <button key={a.id} onClick={() => a.leadId && openLead(a.leadId)} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-[#fcfbf7]">
                <div className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-[#e7eee8] text-[#2d5941]"><Bot size={14} /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-bold text-[#2a3934]">{a.ruleName}{a.leadName ? <span className="font-normal text-[#6c7872]"> · {a.leadName}</span> : null}</div>
                  <div className="truncate text-[11.5px] text-[#7a8680]">{a.detail?.split("\n").join(" · ")}</div>
                </div>
                <div className="flex-none text-[10.5px] text-[#a2a9a4]">{relative(a.createdAt)}</div>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-4 flex items-end justify-between">
            <div>
              <div className="eyebrow">Next 7 days</div>
              <h2 className="mt-1 font-serif text-[25px] font-semibold">Site visits</h2>
            </div>
            <Link href={`${basePath}/visits`} className="text-[11.5px] font-bold text-[#e4512a]">Calendar</Link>
          </div>
          <div className="space-y-3">
            {upcomingVisits.length === 0 && <div className="panel p-5 text-[12px] text-[#7f8983]">No visits booked. Qualified leads get a "book a visit" task automatically.</div>}
            {upcomingVisits.map((v) => (
              <button key={v.id} onClick={() => openLead(v.leadId)} className="inventory-card w-full text-left">
                <div className="property-art blue !h-[74px] !w-[64px]"><CalendarDays size={18} /><span className="!text-[9px]">{new Date(v.scheduledAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}</span></div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-[#2a3934]">{v.leadName}</div>
                  <div className="mt-0.5 text-[11px] text-[#8a958e]">{v.projectName}</div>
                  <div className="mt-2 text-[11px] font-semibold text-[#456891]">{fmtDateTime(v.scheduledAt)}</div>
                  <div className="text-[10.5px] text-[#9aa19c]">{v.ownerName} · {v.reminderSentAt ? "reminder sent" : "reminder scheduled"}</div>
                </div>
              </button>
            ))}
          </div>
          <div className="mt-6 rounded-2xl bg-[#243b35] p-4 text-white">
            <div className="text-[11px] font-bold uppercase tracking-[.12em] text-[#b9d4be]">Demand by locality</div>
            <div className="mt-3 space-y-2">
              {localities.map((l) => (
                <Link key={l.name} href={`/leads?locality=${encodeURIComponent(l.name)}`} className="flex items-center justify-between text-[12px] text-[#d8e3dc] hover:text-white">
                  <span>{l.name}</span>
                  <span className="mono rounded bg-white/10 px-1.5 text-[11px]">{l.count}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, detail, tone }: { icon: typeof Users; label: string; value: string; detail: string; tone: string }) {
  return (
    <div className={`kpi-card ${tone}`}>
      <div className="flex items-start justify-between">
        <span className="eyebrow !text-current !opacity-70">{label}</span>
        <div className="kpi-icon"><Icon size={16} /></div>
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <div className="font-serif text-[30px] font-semibold leading-none">{value}</div>
        <div className="text-right text-[10.5px] font-bold opacity-75">{detail}</div>
      </div>
    </div>
  );
}
