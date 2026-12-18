import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import serif from "@fontsource/fraunces/files/fraunces-latin-600-normal.woff2?url";
import sans500 from "@fontsource/inter/files/inter-latin-500-normal.woff2?url";
import sans700 from "@fontsource/inter/files/inter-latin-700-normal.woff2?url";
import sans800 from "@fontsource/inter/files/inter-latin-800-normal.woff2?url";
import { REEL, drawReel, loadReelFonts, type ReelSpec } from "./renderer";

export const ensureReelFonts = () => loadReelFonts({ serif, sans500, sans700, sans800 });

const AVC_CODECS = ["avc1.640028", "avc1.4d0028", "avc1.42002a", "avc1.640033"];

async function pickCodec() {
  if (typeof VideoEncoder === "undefined") return null;
  for (const codec of AVC_CODECS) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({ codec, width: REEL.w, height: REEL.h, bitrate: 6_000_000, framerate: REEL.fps });
      if (supported) return codec;
    } catch { /* try next */ }
  }
  return null;
}

/** Renders the reel to a file. MP4 via WebCodecs when available (fast), otherwise WebM in real time. */
export async function exportReel(spec: ReelSpec, onProgress: (p: number) => void): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  await ensureReelFonts();
  const canvas = document.createElement("canvas");
  canvas.width = REEL.w;
  canvas.height = REEL.h;
  const ctx = canvas.getContext("2d")!;
  const total = REEL.fps * REEL.duration;
  const codec = await pickCodec();

  if (codec) {
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: REEL.w, height: REEL.h, frameRate: REEL.fps }, fastStart: "in-memory" });
    let failure: unknown = null;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
    encoder.configure({ codec, width: REEL.w, height: REEL.h, bitrate: 6_000_000, framerate: REEL.fps });
    for (let i = 0; i < total; i++) {
      if (failure) throw failure;
      drawReel(ctx, spec, i / REEL.fps);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / REEL.fps), duration: Math.round(1e6 / REEL.fps) });
      encoder.encode(frame, { keyFrame: i % (REEL.fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
      if (i % 15 === 0) { onProgress(i / total); await new Promise((r) => setTimeout(r, 0)); }
    }
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
    onProgress(1);
    return { blob: new Blob([muxer.target.buffer], { type: "video/mp4" }), ext: "mp4" };
  }

  // Fallback: record the canvas while playing it in real time.
  const stream = canvas.captureStream(REEL.fps);
  const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(250);
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      drawReel(ctx, spec, Math.min(t, REEL.duration));
      onProgress(Math.min(1, t / REEL.duration));
      if (t < REEL.duration) requestAnimationFrame(tick);
      else resolve();
    };
    tick();
  });
  rec.stop();
  await done;
  const ext = mime.startsWith("video/mp4") ? "mp4" : "webm";
  return { blob: new Blob(parts, { type: mime.split(";")[0] }), ext };
}

export async function loadPhotos(files: FileList | File[]): Promise<ImageBitmap[]> {
  const list = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, 8);
  return Promise.all(list.map((f) => createImageBitmap(f)));
}
