import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Shell from "./components/crm/Shell";
import { Loading } from "./components/crm/ui";
import { trpc } from "./lib/trpc";
import type { ConsoleType } from "./lib/crm";
import NotFound from "@/pages/NotFound";

const ConsolePortal = lazy(() => import("./pages/ConsolePortal"));
const ConsoleLogin = lazy(() => import("./pages/ConsoleLogin"));
const Overview = lazy(() => import("./pages/Overview"));
const Leads = lazy(() => import("./pages/Leads"));
const Pipeline = lazy(() => import("./pages/Pipeline"));
const Tasks = lazy(() => import("./pages/Tasks"));
const Visits = lazy(() => import("./pages/Visits"));
const Inventory = lazy(() => import("./pages/Inventory"));
const Automations = lazy(() => import("./pages/Automations"));
const Team = lazy(() => import("./pages/Team"));
const Reports = lazy(() => import("./pages/Reports"));
const Settings = lazy(() => import("./pages/Settings"));
const Enquire = lazy(() => import("./pages/Enquire"));

function ConsoleGuard({ consoleType, children }: { consoleType: ConsoleType; children: ReactNode }) {
  const [, navigate] = useLocation();
  const session = trpc.crm.auth.session.useQuery();

  useEffect(() => {
    if (session.isLoading || !session.data) return;
    if (!session.data.authenticated) {
      navigate(`/${consoleType}/login`, { replace: true });
    } else if (session.data.consoleType !== consoleType) {
      navigate(`/${session.data.consoleType}`, { replace: true });
    }
  }, [session.isLoading, session.data, consoleType, navigate]);

  if (session.isLoading || !session.data?.authenticated || session.data.consoleType !== consoleType) {
    return (
      <div className="min-h-screen bg-[#f8f7f3] px-4 py-16">
        <Loading label="Verifying console access" />
      </div>
    );
  }

  return (
    <Shell consoleType={consoleType}>
      <Suspense fallback={<Loading />}>{children}</Suspense>
    </Shell>
  );
}

function AdminDesk() {
  return (
    <ConsoleGuard consoleType="admin">
      <Switch>
        <Route path="/admin" component={Overview} />
        <Route path="/admin/leads" component={Leads} />
        <Route path="/admin/pipeline" component={Pipeline} />
        <Route path="/admin/tasks" component={Tasks} />
        <Route path="/admin/visits" component={Visits} />
        <Route path="/admin/inventory" component={Inventory} />
        <Route path="/admin/automations" component={Automations} />
        <Route path="/admin/team" component={Team} />
        <Route path="/admin/reports" component={Reports} />
        <Route path="/admin/settings" component={Settings} />
        <Route component={NotFound} />
      </Switch>
    </ConsoleGuard>
  );
}

function AgentDesk() {
  return (
    <ConsoleGuard consoleType="agent">
      <Switch>
        <Route path="/agent" component={Overview} />
        <Route path="/agent/leads" component={Leads} />
        <Route path="/agent/pipeline" component={Pipeline} />
        <Route path="/agent/tasks" component={Tasks} />
        <Route path="/agent/visits" component={Visits} />
        <Route path="/agent/inventory" component={Inventory} />
        <Route path="/agent/reports" component={Reports} />
        <Route component={NotFound} />
      </Switch>
    </ConsoleGuard>
  );
}

function LegacyRedirect() {
  const [location] = useLocation();
  const session = trpc.crm.auth.session.useQuery();
  if (session.isLoading) {
    return (
      <div className="min-h-screen bg-[#f8f7f3] px-4 py-16">
        <Loading label="Redirecting" />
      </div>
    );
  }
  if (!session.data?.authenticated) return <Redirect to="/" />;
  const search = typeof window !== "undefined" ? window.location.search : "";
  return <Redirect to={`/${session.data.consoleType}${location}${search}`} />;
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster position="bottom-right" />
          <Suspense fallback={<Loading />}>
            <Switch>
              <Route path="/" component={ConsolePortal} />
              <Route path="/enquire" component={Enquire} />
              <Route path="/admin/login">{() => <ConsoleLogin consoleType="admin" />}</Route>
              <Route path="/agent/login">{() => <ConsoleLogin consoleType="agent" />}</Route>
              <Route path="/admin/:rest*" component={AdminDesk} />
              <Route path="/admin" component={AdminDesk} />
              <Route path="/agent/:rest*" component={AgentDesk} />
              <Route path="/agent" component={AgentDesk} />
              <Route path="/leads" component={LegacyRedirect} />
              <Route path="/pipeline" component={LegacyRedirect} />
              <Route path="/tasks" component={LegacyRedirect} />
              <Route path="/visits" component={LegacyRedirect} />
              <Route path="/inventory" component={LegacyRedirect} />
              <Route path="/automations" component={LegacyRedirect} />
              <Route path="/team" component={LegacyRedirect} />
              <Route path="/reports" component={LegacyRedirect} />
              <Route path="/settings" component={LegacyRedirect} />
              <Route component={NotFound} />
            </Switch>
          </Suspense>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
