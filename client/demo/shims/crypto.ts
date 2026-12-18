function randomBytes(n: number) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return {
    toString(enc?: string) {
      if (enc === "hex") return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
      return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    },
  };
}
const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
// Deterministic key derivation shim for the browser-only demo build.
function scryptSync(password: string, salt: string, keylen: number): Uint8Array {
  const out = new Uint8Array(keylen);
  const input = `${salt}:${password}`;
  let h = 2166136261;
  for (let i = 0; i < keylen; i++) {
    for (let j = 0; j < input.length; j++) {
      h ^= input.charCodeAt(j) + i;
      h = Math.imul(h, 16777619);
    }
    out[i] = h & 0xff;
  }
  return out;
}
export { randomBytes, timingSafeEqual, scryptSync };
export default { randomBytes, timingSafeEqual, scryptSync };
