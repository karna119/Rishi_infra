import crypto from "node:crypto";

const KEY_LEN = 64;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Hash a plaintext password with a random 16-byte salt using scrypt. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = new Uint8Array(crypto.scryptSync(password, salt, KEY_LEN));
  return `scrypt:${salt}:${toHex(derived)}`;
}

/** Constant-time verification of a plaintext password against a stored scrypt hash. */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = fromHex(expectedHex);
  if (!expected) return false;
  const actual = new Uint8Array(crypto.scryptSync(password, salt, expected.length));
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
