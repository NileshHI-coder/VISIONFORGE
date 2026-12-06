import { useEffect, useRef } from "react";
import { getRaster } from "@/lib/visionforge/generate";
import type { MeasuredDefect, ScenarioConfig } from "@/lib/visionforge/types";
import { DEFECT_LABEL } from "@/lib/visionforge/types";

const MASK_TINT: Record<string, [number, number, number]> = {
  scratch: [232, 236, 240],
  dent: [80, 150, 210],
  corrosion: [210, 110, 48],
  crack: [240, 210, 80],
  deformation: [180, 140, 220],
  missing_component: [120, 200, 170],
};

export function TaskCanvas({
  config,
  defects,
  showBoxes = false,
  showMask = false,
  className,
}: {
  config: ScenarioConfig;
  defects: MeasuredDefect[];
  showBoxes?: boolean;
  showMask?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const raster = getRaster(config);
    canvas.width = raster.width;
    canvas.height = raster.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pixels = new Uint8ClampedArray(raster.rgba);
    if (showMask) {
      for (let i = 0; i < raster.mask.length; i++) {
        const id = raster.mask[i];
        if (!id) continue;
        const defect = defects.find((item) => item.id === id);
        const tint = MASK_TINT[defect?.type ?? ""] ?? [224, 161, 90];
        const o = i * 4;
        pixels[o] = Math.round(pixels[o]! * 0.45 + tint[0] * 0.55);
        pixels[o + 1] = Math.round(pixels[o + 1]! * 0.45 + tint[1] * 0.55);
        pixels[o + 2] = Math.round(pixels[o + 2]! * 0.45 + tint[2] * 0.55);
      }
    }
    ctx.putImageData(new ImageData(pixels, raster.width, raster.height), 0, 0);
    if (showBoxes) {
      ctx.lineWidth = 2;
      ctx.font = "13px IBM Plex Mono, monospace";
      for (const defect of defects) {
        const [x1, y1, x2, y2] = defect.bbox;
        ctx.strokeStyle = "#e0a15a";
        ctx.strokeRect(x1 + 0.5, y1 + 0.5, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
        const caption = `${defect.id} ${DEFECT_LABEL[defect.type]}`;
        const width = ctx.measureText(caption).width + 8;
        const labelTop = y1 >= 18 ? y1 - 18 : Math.min(y1, raster.height - 18);
        ctx.fillStyle = "#1c140c";
        ctx.fillRect(x1, labelTop, width, 18);
        ctx.fillStyle = "#e0a15a";
        ctx.fillText(caption, x1 + 4, labelTop + 13);
      }
    }
  }, [config, defects, showBoxes, showMask]);

  return (
    <canvas
      ref={ref}
      className={className ?? "h-auto w-full rounded-md border border-line bg-surface"}
    />
  );
}
