import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Briefcase, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { errorMessage, type ConsoleType } from "@/lib/crm";
import { Field, inputCls } from "@/components/crm/ui";

export default function ConsoleLogin({ consoleType }: { consoleType: ConsoleType }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const session = trpc.crm.auth.session.useQuery();
  const demoAccounts = trpc.crm.auth.demoAccounts.useQuery();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = consoleType === "admin";

  useEffect(() => {
    if (session.data?.authenticated && session.data.consoleType === consoleType) {
      navigate(`/${consoleType}`, { replace: true });
    }
  }, [session.data, consoleType, navigate]);

  const login = trpc.crm.auth.login.useMutation({
    onSuccess: async (data) => {
      try {
        sessionStorage.setItem("hydleads_console_token", data.token);
      } catch {
        // ignore if sessionStorage unavailable
      }
      await utils.crm.invalidate();
      toast.success(`Signed in as ${data.actor.name}`);
      navigate(`/${consoleType}`, { replace: true });
    },
    onError: (e) => {
      setError(errorMessage(e));
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate({ email: email.trim(), password, console: consoleType });
  };

  const matchingDemos = (demoAccounts.data ?? []).filter((a) =>
    isAdmin ? a.role === "admin" : a.role !== "admin",
  );

  return (
    <div className="min-h-screen bg-[#f8f7f3] px-4 py-10 text-[#1d2b2a] md:px-8">
      <div className="mx-auto max-w-[460px]">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#6c7872] hover:text-[#1d2b2a]">
          <ArrowLeft size={14} /> All consoles
        </Link>

        <div className="mt-6 rounded-2xl border border-[#e1ded6] bg-white p-7 shadow-[0_14px_34px_rgba(29,43,42,.05)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="brand-mark"><span>H</span></div>
              <div>
                <div className="font-serif text-[17px] font-semibold leading-none">Hyderabad</div>
                <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[.17em] text-[#76817d]">Realty Leads</div>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10.5px] font-bold uppercase tracking-[.14em] ${
                isAdmin ? "bg-[#243b35] text-[#b9d4be]" : "bg-[#e7eee8] text-[#2d5941]"
              }`}
            >
              {isAdmin ? <ShieldCheck size={13} /> : <Briefcase size={13} />}
              {isAdmin ? "Admin Console" : "Agent Console"}
            </span>
          </div>

          <h1 className="mt-6 font-serif text-[28px] font-semibold tracking-[-.03em] text-[#1c2c2a]">
            {isAdmin ? "Admin sign in" : "Agent sign in"}
          </h1>
          <p className="mt-1.5 text-[13px] text-[#6c7872]">
            {isAdmin
              ? "Enter your administrator credentials to manage team, routing, automations, and desk operations."
              : "Enter your advisor credentials to access your assigned leads, follow-ups, and site visits."}
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-[#f2c6b8] bg-[#fdf2ee] px-3.5 py-2.5 text-[12.5px] font-medium text-[#b6401f]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <Field label="Email address">
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={isAdmin ? "admin@hydrealty.example" : "advisor@hydrealty.example"}
                className={inputCls}
              />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2.5 text-[#8a958e] hover:text-[#1d2b2a]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
            <button
              type="submit"
              disabled={login.isPending}
              className={`mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg text-[13px] font-bold text-white transition disabled:opacity-60 ${
                isAdmin ? "bg-[#243b35] hover:bg-[#1a2c27]" : "bg-[#e4512a] hover:bg-[#c94322]"
              }`}
            >
              <KeyRound size={15} />
              {login.isPending ? "Signing in…" : isAdmin ? "Sign in to Admin Console" : "Sign in to Agent Console"}
            </button>
          </form>

          {matchingDemos.length > 0 && (
            <div className="mt-6 rounded-xl border border-[#e7e4dc] bg-[#f8f7f3] p-3.5">
              <div className="text-[10.5px] font-bold uppercase tracking-[.14em] text-[#76817d]">
                Demo {isAdmin ? "Admin" : "Agent"} Credentials (click to fill)
              </div>
              <div className="mt-2 space-y-1.5">
                {matchingDemos.map((d) => (
                  <button
                    key={d.email}
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword(d.password);
                      setError(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg border border-[#e5e2da] bg-white px-3 py-2 text-left text-[12px] transition hover:border-[#e4512a]"
                  >
                    <div>
                      <div className="font-bold text-[#1d2b2a]">{d.name}</div>
                      <div className="text-[11px] text-[#76817d]">{d.email}</div>
                    </div>
                    <code className="rounded bg-[#f3f2ed] px-2 py-0.5 text-[11px] font-semibold text-[#45544d]">
                      {d.password}
                    </code>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-[#eeeae2] pt-4 text-center text-[12px] text-[#6c7872]">
            {isAdmin ? (
              <>
                Looking for the Advisor desk?{" "}
                <Link href="/agent/login" className="font-bold text-[#e4512a] hover:underline">
                  Go to Agent Console →
                </Link>
              </>
            ) : (
              <>
                Need administrator access?{" "}
                <Link href="/admin/login" className="font-bold text-[#243b35] hover:underline">
                  Go to Admin Console →
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
