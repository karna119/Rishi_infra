// Browser-only build: the real tRPC router, automation engine and demo store run inside the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { trpc } from "@/lib/trpc";
import App from "@/App";
import "./demo.css";
import { router } from "../../server/_core/trpc";
import { crmRouter } from "../../server/crm/router";
import { getRepo } from "../../server/crm/repo";
import { ensureDemoCredentials, ensureReferenceData, seedDemo } from "../../server/crm/seed";
import { runSweep } from "../../server/crm/service";

const demoRouter = router({ crm: crmRouter });

// The artifact sandbox doesn't allow URL changes, so routes live in memory.
const mem = memoryLocation({ path: "/" });

async function boot() {
  const repo = await getRepo();
  await ensureReferenceData(repo);
  await seedDemo(repo);
  await ensureDemoCredentials(repo);
  await runSweep();
  setInterval(() => runSweep().catch(console.error), 60_000);

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const trpcClient = trpc.createClient({
    links: [
      httpBatchLink({
        url: "/api/trpc",
        transformer: superjson,
        fetch: (url, init) => {
          const headers: Record<string, string> = {};
          try {
            const consoleToken = sessionStorage.getItem("hydleads_console_token");
            if (consoleToken) headers["x-console-token"] = consoleToken;
          } catch {
            // ignore
          }
          return fetchRequestHandler({
            endpoint: "/api/trpc",
            req: new Request(new URL(String(url), "https://demo.local"), init as RequestInit),
            router: demoRouter as never,
            createContext: () => ({ req: { ip: "demo", headers }, res: {}, user: null }) as never,
          });
        },
      }),
    ],
  });

  createRoot(document.getElementById("root")!).render(
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <Router hook={mem.hook} searchHook={mem.searchHook}>
          <App />
        </Router>
      </QueryClientProvider>
    </trpc.Provider>,
  );
}

boot().catch((e) => {
  document.getElementById("root")!.innerHTML = `<pre style="padding:24px;color:#b34d39">Demo failed to start: ${String(e?.stack ?? e)}</pre>`;
});
