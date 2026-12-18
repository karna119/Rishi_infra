import { useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Download, ImagePlus, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { formatINR } from "@shared/crm";
import { REEL, defaultHook, drawReel, type ReelSpec } from "@/lib/reel/renderer";
import { ensureReelFonts, exportReel, loadPhotos } from "@/lib/reel/export";
import type { Out } from "@/lib/crm";
import { Field, inputCls } from "./ui";

type ReelRow = Out["youtube"]["overview"]["reels"][number];

function possession(d: Date | string | null | undefined) {
  if (!d) return null;
  const date = new Date(d);
  if (+date <= Date.now()) return "Ready to move";
  return date.toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function specFor(reel: ReelRow, companyName: string, whatsapp: string): Omit<ReelSpec, "hook" | "photos"> & { hook: string } {
  const p = reel.project;
  const priceFrom = p ? formatINR(p.minPrice) : null;
  return {
    code: reel.code,
    hook: defaultHook({ configuration: p?.configuration, locality: p?.locality, priceFrom, propertyType: p?.propertyType }),
    projectName: p?.name ?? reel.title,
    developer: p?.developer,
    locality: p?.locality,
    zone: p?.zone,
    configuration: p?.configuration,
    priceText: p ? `${formatINR(p.minPrice)} – ${formatINR(p.maxPrice).replace("₹", "")}` : null,
    unitsLeft: p?.availableUnits ?? null,
    possession: possession(p?.possessionDate),
    companyName,
    whatsapp: whatsapp || null,
  };
}

export default function ReelMaker({ reel, companyName, whatsapp, onClose }: { reel: ReelRow | null; companyName: string; whatsapp: string; onClose: () => void }) {
  const base = useMemo(() => (reel ? specFor(reel, companyName, whatsapp) : null), [reel, companyName, whatsapp]);
  const [hook, setHook] = useState("");
  const [photos, setPhotos] = useState<ImageBitmap[]>([]);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tRef = useRef(0);

  useEffect(() => {
    if (!base) return;
    setHook(base.hook);
    setPhotos([]);
    setResult(null);
    setProgress(null);
    tRef.current = 0;
  }, [base]);

  const spec: ReelSpec | null = base ? { ...base, hook: hook || base.hook, photos } : null;

  // Live preview loop.
  useEffect(() => {
    if (!spec) return;
    let raf = 0;
    let last = performance.now();
    let alive = true;
    ensureReelFonts().catch(() => {}).finally(() => {
      const loop = (now: number) => {
        if (!alive) return;
        if (playing) tRef.current = (tRef.current + (now - last) / 1000) % REEL.duration;
        last = now;
        const c = canvasRef.current;
        if (c) drawReel(c.getContext("2d")!, spec, tRef.current);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [spec?.hook, photos, playing, base]);

  const doExport = async () => {
    if (!spec) return;
    setResult(null);
    setProgress(0);
    try {
      const { blob, ext } = await exportReel(spec, setProgress);
      setResult({ url: URL.createObjectURL(blob), name: `reel-${spec.code}.${ext}` });
      toast.success(ext === "mp4" ? "MP4 ready — download and upload as a Short" : "Video ready (WebM; YouTube accepts it)");
    } catch (e) {
      toast.error(`Export failed: ${(e as Error).message}`);
    } finally {
      setProgress(null);
    }
  };

  return (
    <Dialog open={!!reel} onOpenChange={(v) => !v && progress === null && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto bg-[#fbfaf6] sm:max-w-[820px]">
        <DialogTitle className="flex items-center gap-2 font-serif text-[24px] font-semibold"><Clapperboard size={22} className="text-[#e4512a]" /> Make the reel · {reel?.code}</DialogTitle>
        <div className="grid gap-6 md:grid-cols-[300px_minmax(0,1fr)]">
          <div>
            <canvas ref={canvasRef} width={REEL.w} height={REEL.h} className="w-full rounded-2xl bg-[#14241f] shadow-lg" style={{ aspectRatio: "9 / 16" }} />
            <button onClick={() => setPlaying((p) => !p)} className="mt-2 flex items-center gap-1 text-[11.5px] font-bold text-[#3b4a44]">{playing ? <Pause size={13} /> : <Play size={13} />} {playing ? "Pause preview" : "Play preview"}</button>
          </div>
          <div className="space-y-4">
            <p className="text-[12px] text-[#6c7872]">30 seconds, 1080×1920: hook → project → price, possession and units left → what they get on WhatsApp → the code. Facts come from your inventory, so keep it up to date.</p>
            <Field label="Hook (first 3 seconds)" hint="A question with the price works best.">
              <input value={hook} onChange={(e) => setHook(e.target.value)} maxLength={70} className={inputCls} />
            </Field>
            <Field label="Photos (optional, up to 8)" hint="Your own site photos or renders. Without photos the reel uses an illustrated skyline.">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#d6d2c8] bg-white px-3 py-3 text-[12px] text-[#5f6c66]">
                <ImagePlus size={16} /> {photos.length ? `${photos.length} photo${photos.length > 1 ? "s" : ""} added — change` : "Choose photos"}
                <input type="file" accept="image/*" multiple hidden onChange={async (e) => { if (e.target.files?.length) setPhotos(await loadPhotos(e.target.files)); }} />
              </label>
            </Field>
            {!whatsapp && <div className="rounded-lg border border-[#eee2cc] bg-[#f4eddf] px-3 py-2 text-[11.5px] text-[#80633a]">Add your WhatsApp number on the YouTube reels page so the last screen shows it.</div>}
            {progress !== null ? (
              <div>
                <div className="mb-1 text-[11.5px] font-semibold">Rendering… {Math.round(progress * 100)}%</div>
                <div className="h-2 rounded-full bg-[#eff0ec]"><div className="h-full rounded-full bg-[#e4512a]" style={{ width: `${progress * 100}%` }} /></div>
              </div>
            ) : (
              <button onClick={doExport} className="flex h-10 items-center gap-2 rounded-lg bg-[#e4512a] px-5 text-[12.5px] font-bold text-white"><Clapperboard size={15} /> Export video</button>
            )}
            {result && (
              <div className="rounded-xl border border-[#d9e6db] bg-[#eef6ef] p-3 text-[12px] text-[#2f4a3b]">
                <a href={result.url} download={result.name} className="inline-flex items-center gap-1.5 font-bold text-[#24724e]"><Download size={14} /> Download {result.name}</a>
                <p className="mt-1">Upload it as a Short, add a track from YouTube's audio library, paste the pinned comment from the reel card, then add the video link to the reel so comment autopilot can watch it.</p>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
