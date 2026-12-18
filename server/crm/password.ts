import crypto from "node:crypto";

const KEY_LEN = 64;

/** Hash a plaintext password with a random 16-byte salt using scrypt. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, KEY_LEN);
  return `scrypt:${salt}:${Buffer.from(derived).toString("hex")}`;
}

/** Constant-time verification of a plaintext password against a stored scrypt hash. */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(crypto.scryptSync(password, salt, expected.length));
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
