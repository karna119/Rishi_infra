// Vertical 1080×1920 reel for a property, drawn frame by frame on a canvas.
// Deterministic: drawReel(ctx, spec, t) always draws the same frame for the same t, so the
// same code previews live in the app, exports MP4 in the browser, and renders offline.

export const REEL = { w: 1080, h: 1920, fps: 30, duration: 30 } as const;

export type ReelSpec = {
  code: string;
  hook: string; // e.g. "4 BHK in Kokapet from ₹1.55 Cr?"
  projectName: string;
  developer?: string | null;
  locality?: string | null;
  zone?: string | null;
  configuration?: string | null;
  priceText?: string | null; // "₹1.55 – 2.15 Cr"
  unitsLeft?: number | null;
  possession?: string | null; // "Dec 2027" or "Ready to move"
  companyName: string;
  whatsapp?: string | null; // display form
  photos?: CanvasImageSource[];
};

const C = { forest: "#243b35", ink: "#14201d", bone: "#f8f4ea", sage: "#b9d4be", red: "#e4512a", gold: "#e9c46a" };
const SERIF = "ReelSerif, Fraunces, Georgia, serif";
const SANS = "ReelSans, Inter, system-ui, sans-serif";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// ---------- easing & timing ----------
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const easeInOut = (x: number) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
/** 0→1 over [a, a+d] */
const prog = (t: number, a: number, d: number) => clamp((t - a) / d);
/** Visibility of a scene [a,b] with fade in/out. */
const vis = (t: number, a: number, b: number, f = 0.45) => Math.min(easeOut(prog(t, a, f)), 1 - easeInOut(prog(t, b - f, f)));

function rng(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- text ----------
function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Shrinks font until text fits in maxLines. Returns lines and size. */
function fit(ctx: Ctx, text: string, font: (s: number) => string, start: number, maxW: number, maxLines: number) {
  let size = start;
  for (; size > 30; size -= 4) {
    ctx.font = font(size);
    const lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines) return { lines, size };
  }
  ctx.font = font(size);
  return { lines: wrap(ctx, text, maxW), size };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- backgrounds ----------
type Tower = { x: number; w: number; h: number; tone: number; win: number[]; crown: number };
const towerCache = new Map<string, Tower[]>();
function towers(seed: string): Tower[] {
  if (towerCache.has(seed)) return towerCache.get(seed)!;
  const r = rng(seed);
  const list: Tower[] = [];
  let x = -120;
  while (x < REEL.w + 400) {
    const w = 110 + r() * 150;
    const h = 300 + r() * 420;
    const cols = Math.max(2, Math.floor(w / 34));
    const rows = Math.floor(h / 46);
    list.push({ x, w, h, tone: r(), crown: Math.floor(r() * 3), win: Array.from({ length: cols * rows }, () => r()) });
    x += w + 14 + r() * 40;
  }
  towerCache.set(seed, list);
  return list;
}

function drawIllustration(ctx: Ctx, spec: ReelSpec, t: number) {
  const { w, h } = REEL;
  // Dusk sky: forest → warm horizon, slowly warming over the reel.
  const warm = 0.35 + 0.4 * (t / REEL.duration);
  ctx.fillStyle = "#14241f"; // opaque base: nothing from the previous frame may show through
  ctx.fillRect(0, 0, w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#14241f");
  sky.addColorStop(0.45, C.forest);
  sky.addColorStop(0.78, `rgba(228,81,42,${0.55 * warm + 0.2})`);
  sky.addColorStop(1, "#f2b06f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // Sun
  const sunY = 1300 - 60 * (t / REEL.duration);
  const sun = ctx.createRadialGradient(760, sunY, 10, 760, sunY, 260);
  sun.addColorStop(0, "rgba(255,214,160,0.95)");
  sun.addColorStop(0.35, "rgba(240,140,90,0.55)");
  sun.addColorStop(1, "rgba(240,140,90,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);
  // Two skyline layers with parallax.
  for (const layer of [0, 1]) {
    const list = towers(`${spec.code}-${layer}`);
    const pan = (layer ? 70 : 30) * (t / REEL.duration);
    const base = h - (layer ? 150 : 330);
    const scale = layer ? 1 : 0.72;
    for (const tw of list) {
      const x = tw.x * (layer ? 1 : 0.85) - pan;
      const th = tw.h * scale;
      const tww = tw.w * scale;
      if (x > w || x + tww < 0) continue;
      ctx.fillStyle = layer ? `rgb(${18 + tw.tone * 10},${32 + tw.tone * 12},${28 + tw.tone * 10})` : `rgba(36,59,53,${0.75})`;
      ctx.fillRect(x, base - th, tww, th + 400);
      if (tw.crown === 1) { ctx.fillRect(x + tww * 0.35, base - th - 40 * scale, tww * 0.3, 40 * scale); }
      if (tw.crown === 2) { ctx.beginPath(); ctx.moveTo(x, base - th); ctx.lineTo(x + tww / 2, base - th - 50 * scale); ctx.lineTo(x + tww, base - th); ctx.fill(); }
      if (!layer) continue;
      // Windows switch on progressively.
      const cols = Math.max(2, Math.floor(tw.w / 34));
      const cw = tww / cols;
      tw.win.forEach((v, i) => {
        const cx = i % cols;
        const cy = Math.floor(i / cols);
        const wy = base - th + 30 + cy * 46 * scale;
        if (wy > base - 10) return;
        const on = v < 0.12 + 0.33 * prog(t, v * 8, 6);
        if (!on) return;
        ctx.fillStyle = v < 0.08 ? "rgba(233,196,106,0.95)" : "rgba(255,226,170,0.75)";
        ctx.fillRect(x + cx * cw + cw * 0.28, wy, cw * 0.44, 18 * scale);
      });
    }
  }
  // Ground
  ctx.fillStyle = "#0e1714";
  ctx.fillRect(0, h - 150, w, 150);
}

function drawPhotos(ctx: Ctx, photos: CanvasImageSource[], t: number) {
  const { w, h, duration } = REEL;
  const n = photos.length;
  const slot = duration / n;
  const idx = Math.min(n - 1, Math.floor(t / slot));
  const draw = (img: CanvasImageSource, local: number, alpha: number) => {
    const iw = (img as { width: number }).width;
    const ih = (img as { height: number }).height;
    const zoom = 1.08 + 0.12 * (local / slot);
    const s = Math.max(w / iw, h / ih) * zoom;
    const dw = iw * s, dh = ih * s;
    const dx = (w - dw) / 2 + (idx % 2 ? -1 : 1) * 40 * (local / slot);
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, dx, (h - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
  };
  draw(photos[idx], t - idx * slot, 1);
  const into = t - (idx + 1) * slot + 0.6;
  if (idx + 1 < n && into > 0) draw(photos[idx + 1], into, easeInOut(into / 0.6));
  // Legibility: darken top and bottom.
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "rgba(10,18,16,0.70)");
  g.addColorStop(0.35, "rgba(10,18,16,0.25)");
  g.addColorStop(0.6, "rgba(10,18,16,0.35)");
  g.addColorStop(1, "rgba(10,18,16,0.85)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// ---------- scenes ----------
const PAD = 84;
const SAFE_W = REEL.w - PAD * 2 - 90; // leave room for the Shorts action buttons on the right

function chip(ctx: Ctx, text: string, x: number, y: number, bg: string, fg: string, size = 34) {
  ctx.font = `700 ${size}px ${SANS}`;
  const tw = ctx.measureText(text).width;
  roundRect(ctx, x, y, tw + size * 1.2, size * 1.9, size * 0.95);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + size * 0.6, y + size * 0.97);
  ctx.textBaseline = "alphabetic";
  return tw + size * 1.2;
}

function sceneHook(ctx: Ctx, s: ReelSpec, t: number) {
  const a = vis(t, 0, 3.6);
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  const tag = `NEW IN ${(s.locality ?? "HYDERABAD").toUpperCase()}`;
  chip(ctx, tag, PAD, 300 - 30 * (1 - easeOut(prog(t, 0, 0.6))), C.red, "#fff", 32);
  const { lines, size } = fit(ctx, s.hook, (z) => `600 ${z}px ${SERIF}`, 120, SAFE_W, 4);
  lines.forEach((line, i) => {
    const p = easeOut(prog(t, 0.25 + i * 0.32, 0.55));
    ctx.globalAlpha = a * p;
    ctx.font = `600 ${size}px ${SERIF}`;
    ctx.fillStyle = C.bone;
    ctx.fillText(line, PAD, 520 + i * size * 1.08 + 50 * (1 - p));
  });
  ctx.restore();
}

function sceneProject(ctx: Ctx, s: ReelSpec, t: number) {
  const a = vis(t, 3.4, 9.2);
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  const p = easeOut(prog(t, 3.5, 0.8));
  ctx.font = `700 34px ${SANS}`;
  ctx.fillStyle = C.sage;
  ctx.fillText((s.developer ? `BY ${s.developer}` : "INTRODUCING").toUpperCase(), PAD, 470);
  const { lines, size } = fit(ctx, s.projectName, (z) => `600 ${z}px ${SERIF}`, 150, SAFE_W, 3);
  ctx.font = `600 ${size}px ${SERIF}`;
  ctx.fillStyle = C.bone;
  lines.forEach((l, i) => ctx.fillText(l, PAD - 60 * (1 - p), 470 + 40 + size * (i + 0.9)));
  const y = 470 + 60 + size * (lines.length + 0.4);
  const q = easeOut(prog(t, 4.3, 0.7));
  ctx.globalAlpha = a * q;
  // Location pin
  ctx.fillStyle = C.red;
  ctx.beginPath();
  ctx.arc(PAD + 22, y + 22, 22, Math.PI, 0);
  ctx.lineTo(PAD + 22, y + 66);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.bone;
  ctx.beginPath();
  ctx.arc(PAD + 22, y + 22, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 52px ${SANS}`;
  ctx.fillText([s.locality, s.zone ? `${s.zone} Hyderabad` : "Hyderabad"].filter(Boolean).join(" · "), PAD + 66, y + 50);
  if (s.configuration) {
    const r = easeOut(prog(t, 5, 0.7));
    ctx.globalAlpha = a * r;
    chip(ctx, s.configuration, PAD, y + 110, "rgba(248,244,234,0.16)", C.bone, 40);
  }
  ctx.restore();
}

function sceneFacts(ctx: Ctx, s: ReelSpec, t: number) {
  const a = vis(t, 9, 19.4);
  if (a <= 0) return;
  const facts = [
    s.priceText && { k: "Price", v: s.priceText },
    s.configuration && { k: "Homes", v: s.configuration },
    s.possession && { k: "Possession", v: s.possession },
    s.unitsLeft !== null && s.unitsLeft !== undefined && { k: "Available", v: s.unitsLeft <= 15 ? `Only ${s.unitsLeft} left` : `${s.unitsLeft} units` },
  ].filter(Boolean) as { k: string; v: string }[];
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = `600 84px ${SERIF}`;
  ctx.fillStyle = C.bone;
  ctx.fillText("The numbers", PAD, 380);
  facts.forEach((f, i) => {
    const p = easeOut(prog(t, 9.6 + i * 1.6, 0.7));
    if (p <= 0) return;
    const y = 470 + i * 250;
    ctx.globalAlpha = a * p;
    const x = PAD + 120 * (1 - p);
    roundRect(ctx, x, y, SAFE_W + 20, 210, 34);
    ctx.fillStyle = i === 0 ? C.bone : "rgba(27,44,39,0.94)";
    ctx.fill();
    ctx.font = `700 34px ${SANS}`;
    ctx.fillStyle = i === 0 ? C.red : C.sage;
    ctx.fillText(f.k.toUpperCase(), x + 44, y + 66);
    const { size } = fit(ctx, f.v, (z) => `600 ${z}px ${SERIF}`, 88, SAFE_W - 60, 1);
    ctx.font = `600 ${size}px ${SERIF}`;
    ctx.fillStyle = i === 0 ? C.ink : C.bone;
    ctx.fillText(f.v, x + 44, y + 160);
  });
  ctx.restore();
}

function sceneOffer(ctx: Ctx, s: ReelSpec, t: number) {
  const a = vis(t, 19.2, 24.4);
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  const { lines, size } = fit(ctx, "On WhatsApp in a minute:", (z) => `600 ${z}px ${SERIF}`, 96, SAFE_W, 2);
  ctx.font = `600 ${size}px ${SERIF}`;
  ctx.fillStyle = C.bone;
  lines.forEach((l, i) => ctx.fillText(l, PAD, 520 + i * size * 1.08));
  const items = ["Full price list", "Options in your budget", "A site-visit slot"];
  items.forEach((it, i) => {
    const p = easeOut(prog(t, 19.8 + i * 0.9, 0.6));
    const y = 520 + lines.length * size * 1.08 + 90 + i * 150;
    ctx.globalAlpha = a * p;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.arc(PAD + 40, y - 18, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(PAD + 22, y - 18);
    ctx.lineTo(PAD + 36, y - 2);
    ctx.lineTo(PAD + 60, y - 36);
    ctx.stroke();
    ctx.font = `700 60px ${SANS}`;
    ctx.fillStyle = C.bone;
    ctx.fillText(it, PAD + 110 + 40 * (1 - p), y);
  });
  ctx.restore();
}

function sceneCta(ctx: Ctx, s: ReelSpec, t: number) {
  const a = easeOut(prog(t, 24.2, 0.6));
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  // Bone panel so the code reads even over busy photos.
  roundRect(ctx, PAD - 24, 330, REEL.w - (PAD - 24) * 2 - 70, 1060, 48);
  ctx.fillStyle = C.bone;
  ctx.fill();
  ctx.font = `700 40px ${SANS}`;
  ctx.fillStyle = C.forest;
  ctx.fillText("SEND THIS CODE ON WHATSAPP", PAD + 30, 440);
  // Code box with a gentle pulse.
  const pulse = 1 + 0.035 * Math.sin((t - 24.2) * Math.PI * 1.6) * easeOut(prog(t, 25, 0.5));
  const bw = REEL.w - (PAD + 30) * 2 - 70;
  ctx.save();
  ctx.translate(PAD + 30 + bw / 2, 610);
  ctx.scale(pulse, pulse);
  roundRect(ctx, -bw / 2, -120, bw, 240, 36);
  ctx.fillStyle = C.forest;
  ctx.fill();
  const { size } = fit(ctx, s.code, (z) => `800 ${z}px ${SANS}`, 190, bw - 80, 1);
  ctx.font = `800 ${size}px ${SANS}`;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(s.code, 0, 8);
  ctx.restore();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const to = s.whatsapp ? `to ${s.whatsapp}` : "number is on our channel page";
  const tf = fit(ctx, to, (z) => `700 ${z}px ${SANS}`, 64, bw, 2);
  ctx.font = `700 ${tf.size}px ${SANS}`;
  ctx.fillStyle = C.ink;
  tf.lines.forEach((l, i) => ctx.fillText(l, PAD + 30, 830 + i * tf.size * 1.15));
  const after = 830 + tf.lines.length * tf.size * 1.15 + 40;
  ctx.font = `500 44px ${SANS}`;
  ctx.fillStyle = "#4c5a54";
  wrap(ctx, `Price list for ${s.projectName} in under a minute.`, bw).slice(0, 2).forEach((l, i) => ctx.fillText(l, PAD + 30, after + i * 58));
  ctx.font = `600 54px ${SERIF}`;
  ctx.fillStyle = C.red;
  ctx.fillText(s.companyName, PAD + 30, 1320);
  ctx.restore();
}

/** Draws the reel at time t (seconds). */
export function drawReel(ctx: Ctx, spec: ReelSpec, t: number) {
  ctx.save();
  if (spec.photos?.length) drawPhotos(ctx, spec.photos, t);
  else drawIllustration(ctx, spec, t);
  // Soft scrim behind text-heavy scenes over the illustration.
  sceneHook(ctx, spec, t);
  sceneProject(ctx, spec, t);
  sceneFacts(ctx, spec, t);
  sceneOffer(ctx, spec, t);
  sceneCta(ctx, spec, t);
  // Progress bar at the very top.
  ctx.fillStyle = "rgba(248,244,234,0.25)";
  ctx.fillRect(0, 0, REEL.w, 8);
  ctx.fillStyle = C.red;
  ctx.fillRect(0, 0, REEL.w * (t / REEL.duration), 8);
  ctx.restore();
}

/** Registers the bundled fonts once; pass the woff2 URLs. */
export async function loadReelFonts(urls: { serif: string; sans500: string; sans700: string; sans800: string }) {
  if (typeof document === "undefined" || (document as { __reelFonts?: boolean }).__reelFonts) return;
  const faces = [
    new FontFace("ReelSerif", `url(${urls.serif})`, { weight: "600" }),
    new FontFace("ReelSans", `url(${urls.sans500})`, { weight: "500" }),
    new FontFace("ReelSans", `url(${urls.sans700})`, { weight: "700" }),
    new FontFace("ReelSans", `url(${urls.sans800})`, { weight: "800" }),
  ];
  for (const f of faces) document.fonts.add(await f.load());
  (document as { __reelFonts?: boolean }).__reelFonts = true;
}

/** Sensible hook line from project data, e.g. "4 BHK in Kokapet from ₹1.55 Cr?" */
export function defaultHook(p: { configuration?: string | null; locality?: string | null; priceFrom?: string | null; propertyType?: string | null }) {
  const what = p.configuration ?? (p.propertyType ? `${p.propertyType}s` : "Homes");
  const where = p.locality ? ` in ${p.locality}` : "";
  return p.priceFrom ? `${what}${where} from ${p.priceFrom}?` : `${what}${where} — worth a look?`;
}
