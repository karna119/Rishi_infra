import { createContext, useContext } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import { trpc } from "./trpc";

export type Out = inferRouterOutputs<AppRouter>["crm"];
export type LeadRow = Out["leads"]["list"]["rows"][number];
export type LeadDetail = Out["leads"]["get"];

export type ConsoleType = "admin" | "agent";

export const DeskContext = createContext<{
  openLead: (id: number) => void;
  newLead: () => void;
  consoleType: ConsoleType;
  basePath: `/${ConsoleType}`;
}>({
  openLead: () => {},
  newLead: () => {},
  consoleType: "admin",
  basePath: "/admin",
});
export const useDesk = () => useContext(DeskContext);

/** Invalidate everything CRM-related after a mutation; automations touch many views at once. */
export function useRefreshCrm() {
  const utils = trpc.useUtils();
  return () => utils.crm.invalidate();
}

export function errorMessage(e: unknown) {
  return (e as { message?: string })?.message ?? "Something went wrong";
}
