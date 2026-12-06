import { getRaster } from "./generate.ts";
import type { MeasuredDefect, ScenarioConfig } from "./types.ts";

const MASK_RGB: Record<string, [number, number, number]> = {
  scratch: [232, 236, 240],
  dent: [80, 150, 210],
  corrosion: [210, 110, 48],
  crack: [240, 210, 80],
  deformation: [180, 140, 220],
  missing_component: [120, 200, 170],
};

export function jpegDataUrl(config: ScenarioConfig, quality = 0.82): string {
  const raster = getRaster(config);
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  const pixels = new Uint8ClampedArray(raster.rgba);
  ctx.putImageData(new ImageData(pixels, raster.width, raster.height), 0, 0);
  return canvas.toDataURL("image/jpeg", quality);
}

export function downloadCanvasPng(filename: string, source: HTMLCanvasElement): void {
  const link = document.createElement("a");
  link.href = source.toDataURL("image/png");
  link.download = filename;
  link.click();
}

export function downloadMaskPng(filename: string, config: ScenarioConfig, defects: MeasuredDefect[]): void {
  const raster = getRaster(config);
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pixels = new Uint8ClampedArray(raster.width * raster.height * 4);
  for (let i = 0; i < raster.mask.length; i++) {
    const id = raster.mask[i] ?? 0;
    const o = i * 4;
    if (!id) {
      pixels[o] = 16;
      pixels[o + 1] = 20;
      pixels[o + 2] = 24;
      pixels[o + 3] = 255;
      continue;
    }
    const defect = defects.find((item) => item.id === id);
    const tint = MASK_RGB[defect?.type ?? ""] ?? [224, 161, 90];
    pixels[o] = tint[0];
    pixels[o + 1] = tint[1];
    pixels[o + 2] = tint[2];
    pixels[o + 3] = 255;
  }
  ctx.putImageData(new ImageData(pixels, raster.width, raster.height), 0, 0);
  downloadCanvasPng(filename, canvas);
}
