import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { STATUS_LABEL, formatINR, type LeadStatus } from "@shared/crm";
import { trpc } from "@/lib/trpc";
import { Loading, PageHeader, STATUS_COLOR } from "@/components/crm/ui";

const axis = { fontSize: 11, fill: "#8a958e" };

export default function Reports() {
  const q = trpc.crm.reports.useQuery();
  if (!q.data) return <Loading />;
  const { funnel, bySource, byLocality, weeks, team, lostReasons } = q.data;
  const top = funnel[0]?.count || 1;
  return (
    <div>
      <PageHeader eyebrow="Reports" title="What's converting" subtitle="Funnel, source quality, locality demand and team responsiveness — computed live from the desk." />

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Funnel</h2>
          <p className="text-[11.5px] text-[#8a958e]">Leads that reached each stage</p>
          <div className="mt-4 space-y-2.5">
            {funnel.map((f, i) => (
              <div key={f.stage} className="flex items-center gap-3">
                <span className="w-[86px] text-[12px] text-[#5f6c66]">{STATUS_LABEL[f.stage as LeadStatus]}</span>
                <div className="h-6 flex-1 rounded-md bg-[#f3f2ed]">
                  <div className="flex h-full items-center rounded-md px-2 text-[11px] font-bold text-[#253531]" style={{ width: `${Math.max(8, (f.count / top) * 100)}%`, background: STATUS_COLOR[f.stage] }}>{f.count}</div>
                </div>
                <span className="mono w-[44px] text-right text-[11px] text-[#8a958e]">{i === 0 ? "" : `${Math.round((f.count / Math.max(1, funnel[i - 1].count)) * 100)}%`}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Weekly flow</h2>
          <p className="text-[11.5px] text-[#8a958e]">New leads vs deals won, last 8 weeks</p>
          <div className="mt-3 h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weeks} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#f0eee8" vertical={false} />
                <XAxis dataKey="week" tick={axis} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e5e2da", fontSize: 12 }} />
                <Line type="monotone" dataKey="leads" name="New leads" stroke="#243b35" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="won" name="Won" stroke="#e4512a" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="panel mt-5 overflow-x-auto p-5">
        <h2 className="font-serif text-[19px] font-semibold">Source quality</h2>
        <p className="text-[11.5px] text-[#8a958e]">Where to put the marketing budget</p>
        <table className="mt-3 w-full min-w-[600px] text-[12.5px]">
          <thead>
            <tr className="border-b border-[#eeeae2] text-left text-[10px] uppercase tracking-[.12em] text-[#9aa19c]">
              <th className="py-2">Source</th><th>Leads</th><th>Site visits</th><th>Won</th><th>Conversion</th><th>Avg score</th><th className="text-right">Won value</th>
            </tr>
          </thead>
          <tbody>
            {bySource.map((s) => (
              <tr key={s.source} className="border-b border-[#f3f1ec]">
                <td className="py-2.5 font-bold">{s.source}</td><td>{s.leads}</td><td>{s.visits}</td><td>{s.won}</td>
                <td><span className={`chip ${s.conversion >= 10 ? "bg-[#dff3e8] text-[#24724e]" : "bg-[#eef2f5] text-[#54636c]"}`}>{s.conversion}%</span></td>
                <td className="mono">{s.avgScore}</td><td className="text-right font-bold">{formatINR(s.wonValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Demand by locality</h2>
          <p className="text-[11.5px] text-[#8a958e]">Open vs total enquiries</p>
          <div className="mt-3 h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byLocality.slice(0, 10)} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#f0eee8" vertical={false} />
                <XAxis dataKey="locality" tick={{ ...axis, fontSize: 10 }} axisLine={false} tickLine={false} interval={0} angle={-25} textAnchor="end" height={60} />
                <YAxis allowDecimals={false} tick={axis} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e5e2da", fontSize: 12 }} />
                <Bar dataKey="leads" name="All leads" fill="#d9d5c8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="open" name="Open" fill="#243b35" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="panel p-5">
          <h2 className="font-serif text-[19px] font-semibold">Team responsiveness</h2>
          <table className="mt-3 w-full text-[12.5px]">
            <thead><tr className="border-b border-[#eeeae2] text-left text-[10px] uppercase tracking-[.12em] text-[#9aa19c]"><th className="py-2">Agent</th><th>Open</th><th>Won</th><th>Overdue</th><th className="text-right">1st response</th></tr></thead>
            <tbody>
              {team.map((t) => (
                <tr key={t.name} className="border-b border-[#f3f1ec]">
                  <td className="py-2.5 font-bold">{t.name}</td><td>{t.open}</td><td>{t.won}</td>
                  <td className={t.overdue ? "font-bold text-[#c4441f]" : ""}>{t.overdue}</td>
                  <td className="mono text-right">{t.firstResponse ?? "—"}{t.firstResponse !== null && "m"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {lostReasons.length > 0 && (
            <>
              <div className="eyebrow mb-2 mt-6">Lost reasons</div>
              {lostReasons.map((r) => <div key={r.reason} className="flex justify-between py-1 text-[12px]"><span>{r.reason}</span><span className="mono">{r.count}</span></div>)}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
