import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  BarChart3, Bell, Bot, Briefcase, Building2, CalendarDays, CheckSquare, Columns3, LayoutDashboard, LogOut, Menu, Plus, Search, Settings, ShieldCheck, Users, UsersRound, X,
} from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { trpc } from "@/lib/trpc";
import { DeskContext, type ConsoleType } from "@/lib/crm";
import { Avatar, relative } from "./ui";
import LeadDrawer from "./LeadDrawer";
import NewLeadDialog from "./NewLeadDialog";

function buildNav(consoleType: ConsoleType) {
  const base = `/${consoleType}`;
  if (consoleType === "agent") {
    return [
      {
        section: "Sales Desk",
        items: [
          { href: `${base}`, label: "My Desk", icon: LayoutDashboard, exact: true },
          { href: `${base}/leads`, label: "My Leads", icon: Users },
          { href: `${base}/pipeline`, label: "Pipeline", icon: Columns3 },
          { href: `${base}/tasks`, label: "Follow-ups", icon: CheckSquare, badge: "overdue" as const },
          { href: `${base}/visits`, label: "Site visits", icon: CalendarDays },
          { href: `${base}/inventory`, label: "Inventory", icon: Building2 },
          { href: `${base}/reports`, label: "My performance", icon: BarChart3 },
        ],
      },
    ];
  }
  return [
    {
      section: "Workspace",
      items: [
        { href: `${base}`, label: "Overview", icon: LayoutDashboard, exact: true },
        { href: `${base}/leads`, label: "Leads", icon: Users },
        { href: `${base}/pipeline`, label: "Pipeline", icon: Columns3 },
        { href: `${base}/tasks`, label: "Follow-ups", icon: CheckSquare, badge: "overdue" as const },
        { href: `${base}/visits`, label: "Site visits", icon: CalendarDays },
        { href: `${base}/inventory`, label: "Inventory", icon: Building2 },
      ],
    },
    {
      section: "Automation & Admin",
      items: [
        { href: `${base}/automations`, label: "Automations", icon: Bot },
        { href: `${base}/team`, label: "Team & routing", icon: UsersRound },
        { href: `${base}/reports`, label: "Reports", icon: BarChart3 },
        { href: `${base}/settings`, label: "Settings", icon: Settings },
      ],
    },
  ];
}

function SideNav({ consoleType, onNavigate }: { consoleType: ConsoleType; onNavigate?: () => void }) {
  const [location, navigate] = useLocation();
  const utils = trpc.useUtils();
  const me = trpc.crm.me.useQuery();
  const dash = trpc.crm.dashboard.useQuery(undefined, { staleTime: 30_000 });
  const logout = trpc.crm.auth.logout.useMutation({
    onSuccess: async () => {
      try {
        sessionStorage.removeItem("hydleads_console_token");
      } catch {
        // ignore
      }
      await utils.crm.invalidate();
      onNavigate?.();
      navigate(`/${consoleType}/login`, { replace: true });
    },
  });
  const overdue = dash.data?.kpis.overdueFollowUps ?? 0;
  const base = `/${consoleType}`;
  const nav = buildNav(consoleType);
  const isAdminConsole = consoleType === "admin";
  return (
    <div className="flex h-full flex-col px-5 py-6">
      <Link href={base} onClick={onNavigate} className="flex items-center gap-3 px-2">
        <div className="brand-mark"><span>H</span></div>
        <div>
          <div className="font-serif text-[17px] font-semibold leading-none">Hyderabad</div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-[.17em] text-[#76817d]">Realty Leads</div>
        </div>
      </Link>
      <div className="mt-4 px-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.14em] ${
            isAdminConsole ? "bg-[#243b35] text-[#b9d4be]" : "bg-[#e7eee8] text-[#2d5941]"
          }`}
        >
          {isAdminConsole ? <ShieldCheck size={12} /> : <Briefcase size={12} />}
          {isAdminConsole ? "Admin Console" : "Agent Console"}
        </span>
      </div>
      {nav.map((group) => (
        <div key={group.section}>
          <div className="mt-7 px-2 text-[10px] font-bold uppercase tracking-[.18em] text-[#939b96]">{group.section}</div>
          <nav className="mt-3 space-y-1">
            {group.items.map(({ href, label, icon: Icon, ...rest }) => {
              const active = "exact" in rest && rest.exact ? location === href : location.startsWith(href);
              return (
                <Link key={href} href={href} onClick={onNavigate} className={`nav-item ${active ? "nav-item-active" : ""}`}>
                  <Icon size={17} strokeWidth={1.8} />
                  <span>{label}</span>
                  {"badge" in rest && overdue > 0 && <span className="ml-auto rounded-full bg-[#fae1d8] px-2 py-0.5 text-[10px] font-bold text-[#b6401f]">{overdue}</span>}
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
      <div className="mt-auto rounded-2xl border border-[#dfe4da] bg-[#e7eee8] p-4">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.12em] text-[#4b775b]"><Bot size={14} /> Autopilot on</div>
        <p className="mt-2 text-[12px] leading-relaxed text-[#496054]">
          <strong>{dash.data?.kpis.automationsLast7d ?? "—"}</strong> automations and <strong>{dash.data?.kpis.messagesLast7d ?? "—"}</strong> buyer messages this week.
        </p>
        {isAdminConsole && (
          <Link href={`${base}/automations`} onClick={onNavigate} className="mt-3 inline-block text-[11px] font-bold text-[#2d6948]">See the playbook →</Link>
        )}
      </div>
      <div className="mt-5 flex items-center gap-3 border-t border-[#e1ded6] pt-4">
        <Avatar name={me.data?.name ?? "You"} size={32} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-bold">{me.data?.name ?? "…"}</div>
          <div className="text-[11px] text-[#85908b]">{me.data?.isAdmin ? "Admin" : "Advisor"}{me.data?.demo ? " · demo" : ""}</div>
        </div>
        <button
          type="button"
          onClick={() => logout.mutate()}
          title="Sign out"
          aria-label="Sign out"
          className="rounded-lg p-1.5 text-[#76817d] hover:bg-[#e8e5dc] hover:text-[#1d2b2a]"
        >
          <LogOut size={15} />
        </button>
      </div>
    </div>
  );
}

function Notifications({ basePath }: { basePath: string }) {
  const utils = trpc.useUtils();
  const me = trpc.crm.me.useQuery(undefined, { refetchInterval: 60_000 });
  const list = trpc.crm.notifications.list.useQuery(undefined, { refetchInterval: 60_000 });
  const markRead = trpc.crm.notifications.markRead.useMutation({ onSuccess: () => { utils.crm.notifications.invalidate(); utils.crm.me.invalidate(); } });
  const [, navigate] = useLocation();
  const unread = me.data?.unread ?? 0;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="icon-button relative" aria-label="Notifications">
          <Bell size={18} />
          {unread > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#e4512a] px-1 text-[9px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b border-[#eeeae2] px-4 py-3">
          <div className="text-[13px] font-bold">Notifications</div>
          {unread > 0 && <button onClick={() => markRead.mutate({})} className="text-[11px] font-bold text-[#e4512a]">Mark all read</button>}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {(list.data ?? []).length === 0 && <div className="px-4 py-10 text-center text-[12px] text-[#8a958e]">You're all caught up.</div>}
          {(list.data ?? []).map((n) => (
            <button
              key={n.id}
              onClick={() => { if (!n.readAt) markRead.mutate({ id: n.id }); if (n.leadId) navigate(`${basePath}/leads?lead=${n.leadId}`); }}
              className={`block w-full border-b border-[#f3f1ec] px-4 py-3 text-left hover:bg-[#fbfaf6] ${n.readAt ? "opacity-60" : ""}`}
            >
              <div className="flex items-start gap-2">
                {!n.readAt && <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[#e4512a]" />}
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#2a3934]">{n.title}</div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-[#6c7872]">{n.message}</div>
                  <div className="mt-1 text-[10px] text-[#a2a9a4]">{relative(n.createdAt)}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function Shell({ consoleType, children }: { consoleType: ConsoleType; children: ReactNode }) {
  const basePath: `/${ConsoleType}` = `/${consoleType}`;
  const [leadId, setLeadId] = useState<number | null>(() => {
    const p = new URLSearchParams(window.location.search).get("lead");
    return p ? Number(p) : null;
  });
  const [creating, setCreating] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [q, setQ] = useState("");
  const [, navigate] = useLocation();
  const me = trpc.crm.me.useQuery();

  // Keep ?lead= in sync for shareable deep links.
  const openLead = (id: number) => {
    setLeadId(id);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("lead", String(id));
      window.history.replaceState(null, "", url);
    } catch { /* sandboxed preview: no URL sync */ }
  };
  const closeLead = () => {
    setLeadId(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("lead");
      window.history.replaceState(null, "", url);
    } catch { /* sandboxed preview */ }
  };

  return (
    <DeskContext.Provider value={{ openLead, newLead: () => setCreating(true), consoleType, basePath }}>
      <div className="min-h-screen bg-[#f8f7f3] text-[#1d2b2a]">
        <aside className="fixed inset-y-0 left-0 z-20 hidden w-[238px] overflow-y-auto border-r border-[#e5e2da] bg-[#f3f2ed] lg:block">
          <SideNav consoleType={consoleType} />
        </aside>
        <Sheet open={mobileNav} onOpenChange={setMobileNav}>
          <SheetContent side="left" className="w-[260px] bg-[#f3f2ed] p-0"><SideNav consoleType={consoleType} onNavigate={() => setMobileNav(false)} /></SheetContent>
        </Sheet>
        <main className="lg:pl-[238px]">
          <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#e7e4dc] bg-[#f8f7f3]/90 px-4 py-3 backdrop-blur md:px-6 lg:px-10">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="lg:hidden"><button className="icon-button" onClick={() => setMobileNav(true)} aria-label="Menu"><Menu size={18} /></button></div>
              <form
                className="relative w-full max-w-[340px]"
                onSubmit={(e) => { e.preventDefault(); navigate(`${basePath}/leads?search=${encodeURIComponent(q)}`); }}
              >
                <Search size={15} className="absolute left-3 top-2.5 text-[#9ca59f]" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, locality, ID…" className="h-9 w-full rounded-lg border border-[#e1e2dc] bg-white pl-9 pr-8 text-[12px] outline-none placeholder:text-[#a5aca8] focus:border-[#e4512a]" />
                {q && <button type="button" onClick={() => setQ("")} className="absolute right-2 top-2.5 text-[#a5aca8]"><X size={14} /></button>}
              </form>
            </div>
            <div className="flex items-center gap-2">
              {me.data?.demo && <span className="hidden rounded-md bg-[#f4eddf] px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#80633a] md:inline">Demo workspace</span>}
              <Notifications basePath={basePath} />
              <button onClick={() => setCreating(true)} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#e4512a] px-3.5 text-[12px] font-bold text-white shadow-[0_5px_15px_rgba(228,81,42,.18)] hover:bg-[#c94322]">
                <Plus size={16} /> <span className="hidden sm:inline">Add lead</span>
              </button>
            </div>
          </header>
          <div className="mx-auto max-w-[1500px] px-4 py-7 md:px-6 lg:px-10">{children}</div>
        </main>
        <LeadDrawer leadId={leadId} onClose={closeLead} />
        <NewLeadDialog
          open={creating}
          onOpenChange={setCreating}
          onCreated={(id, duplicate) => {
            toast.success(duplicate ? "Existing buyer found — enquiry merged and owner alerted" : "Lead captured — routed, matched and welcomed automatically");
            openLead(id);
          }}
        />
      </div>
    </DeskContext.Provider>
  );
}
