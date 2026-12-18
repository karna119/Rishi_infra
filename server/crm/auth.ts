import { TRPCError } from "@trpc/server";
import { parse as parseCookieHeader } from "cookie";
import { SignJWT, jwtVerify } from "jose";
import { verifyPassword } from "./password";
import type { Repo } from "./repo";
import type { Actor } from "./service";

export const CONSOLE_COOKIE_NAME = "hydleads_console_session";
export const CONSOLE_TOKEN_HEADER = "x-console-token";
export type ConsoleType = "admin" | "agent";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET || "hydleads-local-console-secret";
  return new TextEncoder().encode(secret);
}

export async function signConsoleSession(userId: number, consoleType: ConsoleType): Promise<string> {
  const exp = Math.floor((Date.now() + SESSION_TTL_MS) / 1000);
  return new SignJWT({ uid: userId, console: consoleType, typ: "console" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setExpirationTime(exp)
    .sign(getSecretKey());
}

export async function verifyConsoleSession(
  token: string | null | undefined,
): Promise<{ userId: number; consoleType: ConsoleType } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"] });
    const { uid, console: consoleType, typ } = payload as Record<string, unknown>;
    if (typ !== "console" || typeof uid !== "number" || !Number.isInteger(uid)) return null;
    if (consoleType !== "admin" && consoleType !== "agent") return null;
    return { userId: uid, consoleType };
  } catch {
    return null;
  }
}

export function extractConsoleToken(req: { headers?: Record<string, unknown> } | undefined): string | null {
  const headers = req?.headers;
  if (!headers) return null;
  const headerVal = headers[CONSOLE_TOKEN_HEADER];
  if (typeof headerVal === "string" && headerVal.trim()) return headerVal.trim();
  const cookieHeader = headers.cookie;
  if (typeof cookieHeader === "string" && cookieHeader.length > 0) {
    const parsed = parseCookieHeader(cookieHeader);
    const val = parsed[CONSOLE_COOKIE_NAME];
    if (val) return val;
  }
  return null;
}

export function consoleCookieOptions(req: { secure?: boolean; headers?: Record<string, unknown> } | undefined) {
  const isHttps = Boolean(req?.secure || req?.headers?.["x-forwarded-proto"] === "https");
  return {
    httpOnly: true,
    path: "/",
    sameSite: (isHttps ? "none" : "lax") as "none" | "lax",
    secure: isHttps,
    maxAge: SESSION_TTL_MS,
  };
}

export async function authenticateConsoleCredentials(
  repo: Repo,
  email: string,
  password: string,
  consoleType: ConsoleType,
): Promise<{ actor: Actor; consoleType: ConsoleType }> {
  const normalized = email.trim().toLowerCase();
  const creds = await repo.all("userCredentials");
  const cred = creds.find((c) => c.email.toLowerCase() === normalized);
  if (!cred || !verifyPassword(password, cred.passwordHash)) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid email or password" });
  }
  const user = await repo.get("users", cred.userId);
  if (!user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Account not found" });
  }
  if (consoleType === "admin" && user.role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This account is an Agent account. Please sign in at the Agent Console.",
    });
  }
  if (consoleType === "agent" && user.role === "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This is an Admin account. Please sign in at the Admin Console.",
    });
  }
  let profile = (await repo.all("salesProfiles", { userId: user.id }))[0];
  if (profile && !profile.isActive) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This account is paused. Contact an admin." });
  }
  if (!profile) {
    profile = await repo.insert("salesProfiles", {
      userId: user.id,
      displayName: user.name || user.email || "Team member",
      email: user.email ?? null,
    });
  }
  await repo.update("users", user.id, { lastSignedIn: new Date() });
  return {
    actor: {
      userId: user.id,
      profileId: profile.id,
      isAdmin: user.role === "admin",
      name: profile.displayName,
    },
    consoleType,
  };
}

export async function resolveConsoleSession(
  repo: Repo,
  req: { headers?: Record<string, unknown> } | undefined,
): Promise<{ actor: Actor; consoleType: ConsoleType } | null> {
  const token = extractConsoleToken(req);
  const verified = await verifyConsoleSession(token);
  if (!verified) return null;
  const user = await repo.get("users", verified.userId);
  if (!user) return null;
  if (verified.consoleType === "admin" && user.role !== "admin") return null;
  if (verified.consoleType === "agent" && user.role === "admin") return null;
  const profile = (await repo.all("salesProfiles", { userId: user.id }))[0];
  if (!profile || !profile.isActive) return null;
  return {
    actor: {
      userId: user.id,
      profileId: profile.id,
      isAdmin: user.role === "admin",
      name: profile.displayName,
    },
    consoleType: verified.consoleType,
  };
}
