import type { ReactNode } from "react";
import { Flame, Snowflake, Sun } from "lucide-react";
import { STATUS_LABEL, type LeadStatus } from "@shared/crm";
import { cn } from "@/lib/utils";

export const STATUS_TONE: Record<string, string> = {
  new: "bg-[#eef2f5] text-[#54636c]",
  contacted: "bg-[#f9f1df] text-[#9a681e]",
  qualified: "bg-[#e8f3eb] text-[#39704e]",
  site_visit: "bg-[#e9eff9] text-[#456891]",
  negotiation: "bg-[#f8e9e5] text-[#b34d39]",
  won: "bg-[#dff3e8] text-[#24724e]",
  lost: "bg-[#f1efeb] text-[#8a8379]",
  nurture: "bg-[#f1edf5] text-[#735d83]",
};
export const STATUS_COLOR: Record<string, string> = {
  new: "#c8d1d6", contacted: "#e8c77c", qualified: "#8fbd9e", site_visit: "#8eaed3", negotiation: "#df8d78", won: "#74af8c", lost: "#c9c3b8", nurture: "#c3b4cf",
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn("chip", STATUS_TONE[status])}>{STATUS_LABEL[status as LeadStatus] ?? status}</span>;
}

export function TempBadge({ temperature, score }: { temperature: string; score?: number }) {
  const map = {
    hot: { Icon: Flame, cls: "bg-[#fde8e1] text-[#c4441f]" },
    warm: { Icon: Sun, cls: "bg-[#fbf2dc] text-[#9a6a17]" },
    cold: { Icon: Snowflake, cls: "bg-[#e9f0f7] text-[#4c6d90]" },
  } as const;
  const { Icon, cls } = map[temperature as keyof typeof map] ?? map.warm;
  return (
    <span className={cn("chip", cls)} title={`${temperature} lead`}>
      <Icon size={11} /> {score !== undefined && <span className="mono">{score}</span>}
    </span>
  );
}

const AVATAR_COLORS = ["#e9c46a", "#b7d5c1", "#d6c1a7", "#b6c7db", "#cdb9d8", "#f0c3b3", "#c9d7a8"];
export function Avatar({ name, size = 34, className }: { name: string; size?: number; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const color = AVATAR_COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <div className={cn("avatar", className)} style={{ background: color, width: size, height: size, fontSize: Math.max(9, size * 0.3) }}>
      {initials || "?"}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: ReactNode; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="mt-2 font-serif text-[34px] font-semibold tracking-[-.03em] text-[#1c2c2a]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[13.5px] text-[#74807a]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="font-serif text-[18px] font-semibold text-[#2b3a35]">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-md text-[12.5px] text-[#7f8983]">{children}</div>}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-[#8a958e]">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#e4512a] border-t-transparent" /> {label}…
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[.13em] text-[#87928a]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[#9aa19c]">{hint}</span>}
    </label>
  );
}

// ---------- time helpers (IST) ----------
const TZ = "Asia/Kolkata";
export function fmtDateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-IN", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
}
export function fmtTime(d: Date | string) {
  return new Date(d).toLocaleTimeString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
}

export function relative(d: Date | string | null | undefined) {
  if (!d) return "—";
  const diff = new Date(d).getTime() - Date.now();
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60_000);
  const h = Math.round(abs / 3_600_000);
  const days = Math.round(abs / 86_400_000);
  const txt = m < 1 ? "now" : m < 60 ? `${m}m` : h < 24 ? `${h}h` : `${days}d`;
  if (txt === "now") return "just now";
  return diff < 0 ? `${txt} ago` : `in ${txt}`;
}

/** "Today 4:30 pm", "Tomorrow 11:00 am", "Overdue 2d", "Thu 18 Dec" */
export function dueLabel(d: Date | string | null | undefined) {
  if (!d) return "No follow-up";
  const date = new Date(d);
  const now = new Date();
  const key = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: TZ });
  if (date.getTime() < now.getTime()) return `Overdue ${relative(date).replace(" ago", "")}`;
  const tomorrow = new Date(now.getTime() + 86_400_000);
  if (key(date) === key(now)) return `Today ${fmtTime(date)}`;
  if (key(date) === key(tomorrow)) return `Tomorrow ${fmtTime(date)}`;
  return date.toLocaleString("en-IN", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
}

/** Value for <input type="datetime-local"> in IST. */
export function toLocalInput(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}
export function fromLocalInput(v: string) {
  return new Date(`${v}:00+05:30`);
}

export const inputCls = "field-input";
export const selectCls = "field-input appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2387928a%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:12px] bg-[right_10px_center] bg-no-repeat pr-8";
