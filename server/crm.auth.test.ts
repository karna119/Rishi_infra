import { beforeEach, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { CONSOLE_TOKEN_HEADER } from "./crm/auth";
import { hashPassword, verifyPassword } from "./crm/password";
import { MemoryRepo, setRepo } from "./crm/repo";
import { ensureDemoCredentials, ensureReferenceData, seedDemo } from "./crm/seed";

function makeCtx(token?: string): TrpcContext {
  const headers: Record<string, string> = {};
  if (token) headers[CONSOLE_TOKEN_HEADER] = token;
  return {
    user: null,
    req: { protocol: "http", headers } as TrpcContext["req"],
    res: {
      cookie: () => {},
      clearCookie: () => {},
    } as unknown as TrpcContext["res"],
  };
}

describe("console credential authentication", () => {
  let repo: MemoryRepo;

  beforeEach(async () => {
    repo = new MemoryRepo();
    setRepo(repo);
    await ensureReferenceData(repo);
    await seedDemo(repo);
    await ensureDemoCredentials(repo);
  });

  it("hashes and verifies passwords with scrypt", () => {
    const hash = hashPassword("Secret@123");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("Secret@123", hash)).toBe(true);
    expect(verifyPassword("WrongPass", hash)).toBe(false);
  });

  it("allows admin credentials on admin console and blocks them on agent console", async () => {
    const anon = appRouter.createCaller(makeCtx());
    const login = await anon.crm.auth.login({
      email: "yash@hydrealty.example",
      password: "Admin@123",
      console: "admin",
    });
    expect(login.consoleType).toBe("admin");
    expect(login.actor.isAdmin).toBe(true);
    expect(login.token).toBeTruthy();

    const authed = appRouter.createCaller(makeCtx(login.token));
    const session = await authed.crm.auth.session();
    expect(session.authenticated).toBe(true);
    expect(session.consoleType).toBe("admin");

    await expect(
      anon.crm.auth.login({
        email: "yash@hydrealty.example",
        password: "Admin@123",
        console: "agent",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows agent credentials on agent console and blocks them on admin console", async () => {
    const anon = appRouter.createCaller(makeCtx());
    const login = await anon.crm.auth.login({
      email: "rahul@hydrealty.example",
      password: "Agent@123",
      console: "agent",
    });
    expect(login.consoleType).toBe("agent");
    expect(login.actor.isAdmin).toBe(false);

    await expect(
      anon.crm.auth.login({
        email: "rahul@hydrealty.example",
        password: "Agent@123",
        console: "admin",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Agent cannot call admin-only procedures
    const agentCaller = appRouter.createCaller(makeCtx(login.token));
    await expect(
      agentCaller.crm.team.upsertProfile({
        displayName: "Unauthorized Agent",
        email: "unauth@hydrealty.example",
        maxOpenLeads: 20,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects invalid passwords and unauthenticated requests", async () => {
    const anon = appRouter.createCaller(makeCtx());
    await expect(
      anon.crm.auth.login({
        email: "rahul@hydrealty.example",
        password: "wrong-password",
        console: "agent",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    await expect(anon.crm.me()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("lets an admin provision a new agent with credentials who can then sign in", async () => {
    const anon = appRouter.createCaller(makeCtx());
    const adminLogin = await anon.crm.auth.login({
      email: "yash@hydrealty.example",
      password: "Admin@123",
      console: "admin",
    });
    const adminCaller = appRouter.createCaller(makeCtx(adminLogin.token));

    await adminCaller.crm.team.upsertProfile({
      displayName: "Kavita Rao",
      email: "kavita@hydrealty.example",
      password: "NewAgent@99",
      designation: "Senior advisor",
      maxOpenLeads: 30,
      isActive: true,
      role: "user",
    });

    const agentLogin = await anon.crm.auth.login({
      email: "kavita@hydrealty.example",
      password: "NewAgent@99",
      console: "agent",
    });
    expect(agentLogin.actor.name).toBe("Kavita Rao");
    expect(agentLogin.actor.isAdmin).toBe(false);
  });
});
