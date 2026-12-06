import { clamp, fbm, hash2, mulberry32, pick, randInt, shuffle } from "./rng.ts";
import type {
  DefectType,
  Difficulty,
  MeasuredDefect,
  Quadrant,
  RenderOutput,
  ScenarioConfig,
} from "./types.ts";
import { DEFECT_TYPES } from "./types.ts";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Surface {
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
  mask: Uint16Array;
}

interface PlannedDefect {
  id: number;
  type: DefectType;
  cx: number;
  cy: number;
  orientation: number;
  scale: number;
}

const MATERIAL_BASE: Record<string, Rgb> = {
  stainless: { r: 168, g: 172, b: 176 },
  aluminium: { r: 192, g: 196, b: 200 },
  iron: { r: 108, g: 102, b: 96 },
  copper: { r: 176, g: 108, b: 72 },
  galvanized: { r: 162, g: 166, b: 164 },
};

function lum(c: Rgb): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function surfaceOf(w: number, h: number): Surface {
  return { w, h, rgba: new Uint8ClampedArray(w * h * 4), mask: new Uint16Array(w * h) };
}

function inside(s: Surface, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < s.w && y < s.h;
}

function getRgb(s: Surface, x: number, y: number): Rgb {
  const i = (y * s.w + x) * 4;
  return { r: s.rgba[i]!, g: s.rgba[i + 1]!, b: s.rgba[i + 2]! };
}

function setRgb(s: Surface, x: number, y: number, c: Rgb): void {
  if (!inside(s, x, y)) return;
  const i = (y * s.w + x) * 4;
  s.rgba[i] = clamp(c.r, 0, 255);
  s.rgba[i + 1] = clamp(c.g, 0, 255);
  s.rgba[i + 2] = clamp(c.b, 0, 255);
  s.rgba[i + 3] = 255;
}

function stampMask(s: Surface, x: number, y: number, id: number): void {
  if (!inside(s, x, y) || id <= 0) return;
  const p = y * s.w + x;
  if (s.mask[p] === 0) s.mask[p] = id;
}

function paintBackground(s: Surface, config: ScenarioConfig, rng: () => number): void {
  const base = MATERIAL_BASE[config.material] ?? MATERIAL_BASE.stainless!;
  const angle = rng() * Math.PI;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const seed = config.seed >>> 0;
  const light = lightVector(config.lighting, rng);

  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const nx = x / s.w;
      const ny = y / s.h;
      let n = 0;
      if (config.texture === "brushed") {
        const along = (x * cos + y * sin) / 2.2;
        const across = (-x * sin + y * cos) / 46;
        n = fbm(along * 0.15, across, seed + 3) - 0.5;
        n += (hash2(0, y, seed) - 0.5) * 0.35;
      } else if (config.texture === "cast") {
        n = fbm(x / 28, y / 28, seed + 7) - 0.5;
        if (fbm(x / 10, y / 10, seed + 9) < 0.38) n -= 0.22;
      } else {
        n = (fbm(x / 80, y / 80, seed + 5) - 0.5) * 0.35;
      }
      if (config.material === "galvanized") {
        const cell = 26;
        n += (hash2(Math.floor(x / cell), Math.floor(y / cell), seed + 11) - 0.5) * 0.28;
      }

      let shade = 1 + n * 0.22;
      const cx = nx - 0.5;
      const cy = ny - 0.5;
      const vig = 1 - 0.35 * (cx * cx + cy * cy) * 3.2;
      const ndot = nx * light.x + ny * light.y;
      shade *= vig * lightGain(config.lighting, ndot);

      if (config.texture === "polished") {
        const dx = nx - 0.32;
        const dy = ny - 0.28;
        shade += Math.exp(-(dx * dx + dy * dy) / 0.02) * 0.28;
      } else if (config.lighting === "harsh" || config.lighting === "raking") {
        const band = Math.exp(-((ny - 0.22) ** 2) / 0.01) * (config.lighting === "raking" ? 0.08 : 0.16);
        shade += band;
      }

      const edge = Math.min(x, y, s.w - 1 - x, s.h - 1 - y);
      if (edge < s.w * 0.035) shade *= 0.72 + (0.28 * edge) / (s.w * 0.035);

      setRgb(s, x, y, {
        r: base.r * shade,
        g: base.g * shade,
        b: base.b * shade,
      });
    }
  }
}

function lightVector(lighting: ScenarioConfig["lighting"], rng: () => number): { x: number; y: number } {
  if (lighting === "raking") return { x: 1, y: 0.08 };
  if (lighting === "even") return { x: 0.2, y: 0.15 };
  const a = lighting === "low" ? 0.4 : 0.6 + rng() * 0.8;
  return { x: Math.cos(a), y: Math.sin(a) * 0.35 };
}

function lightGain(lighting: ScenarioConfig["lighting"], ndot: number): number {
  if (lighting === "even") return 0.96 + ndot * 0.08;
  if (lighting === "low") return 0.62 + ndot * 0.12;
  if (lighting === "harsh") return ndot > 0.05 ? 1.12 : 0.58;
  if (lighting === "raking") return 0.7 + ndot * 0.55;
  return 0.78 + ndot * 0.4;
}

function paintDistractors(s: Surface, config: ScenarioConfig, rng: () => number, count: number): void {
  for (let i = 0; i < count; i++) {
    const cx = randInt(rng, Math.floor(s.w * 0.15), Math.floor(s.w * 0.85));
    const cy = randInt(rng, Math.floor(s.h * 0.15), Math.floor(s.h * 0.85));
    const rx = randInt(rng, Math.floor(s.w * 0.04), Math.floor(s.w * 0.09));
    const ry = randInt(rng, Math.floor(s.h * 0.02), Math.floor(s.h * 0.05));
    for (let y = cy - ry; y <= cy + ry; y++) {
      for (let x = cx - rx; x <= cx + rx; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny > 1 || !inside(s, x, y)) continue;
        const src = getRgb(s, x, y);
        const stain = mix(src, { r: src.r * 0.92, g: src.g * 0.9, b: src.b * 0.84 }, 0.28);
        setRgb(s, x, y, stain);
      }
    }
  }
}

function chooseTypes(config: ScenarioConfig, rng: () => number): DefectType[] {
  const allowed = config.defectTypes.length > 0 ? [...config.defectTypes] : [...DEFECT_TYPES];
  const count = clamp(Math.round(config.defectCount), 1, 5);
  const unique = shuffle(rng, allowed);
  const out: DefectType[] = [];
  for (let i = 0; i < count; i++) {
    if (i < unique.length) out.push(unique[i]!);
    else out.push(pick(rng, allowed));
  }
  return out;
}

const SLOTS = [
  { x: 0.28, y: 0.28 },
  { x: 0.72, y: 0.3 },
  { x: 0.27, y: 0.72 },
  { x: 0.73, y: 0.7 },
  { x: 0.5, y: 0.26 },
];

function planDefects(config: ScenarioConfig, rng: () => number, types: DefectType[]): PlannedDefect[] {
  const slots = shuffle(rng, SLOTS).slice(0, types.length);
  return types.map((type, i) => {
    const slot = slots[i] ?? SLOTS[i % SLOTS.length]!;
    const jitter = 0.035;
    return {
      id: i + 1,
      type,
      cx: clamp((slot.x + (rng() - 0.5) * jitter) * config.resolution, 8, config.resolution - 8),
      cy: clamp((slot.y + (rng() - 0.5) * jitter) * config.resolution, 8, config.resolution - 8),
      orientation: rng() * Math.PI,
      scale: config.resolution / 512,
    };
  });
}

function paintScratch(s: Surface, d: PlannedDefect, level: Difficulty): void {
  const len =
    (level === "basic" ? 150 : level === "intermediate" ? 120 : 78) * d.scale * (0.85 + (d.id % 3) * 0.08);
  const half = len / 2;
  const ang = d.orientation;
  const x0 = d.cx - Math.cos(ang) * half;
  const y0 = d.cy - Math.sin(ang) * half;
  const x1 = d.cx + Math.cos(ang) * half;
  const y1 = d.cy + Math.sin(ang) * half;
  const width = (level === "advanced" ? 3.2 : 5.4) * d.scale;
  const steps = Math.max(8, Math.ceil(len));
  const px = -Math.sin(ang);
  const py = Math.cos(ang);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const taper = Math.sin(Math.PI * t);
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    const radius = Math.max(1.4, width * (0.45 + 0.7 * taper));
    const r = Math.ceil(radius);
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        const dist = Math.hypot(ox, oy);
        if (dist > radius) continue;
        const ix = Math.round(x + ox);
        const iy = Math.round(y + oy);
        if (!inside(s, ix, iy)) continue;
        const along = ox * px + oy * py;
        const src = getRgb(s, ix, iy);
        const edge = Math.abs(along) > radius * 0.72;
        const tone = edge
          ? mix(src, { r: 24, g: 24, b: 28 }, 0.35)
          : { r: 244, g: 246, b: 248 };
        setRgb(s, ix, iy, tone);
        if (dist < radius * 0.82) stampMask(s, ix, iy, d.id);
      }
    }
  }
}

function paintDent(s: Surface, d: PlannedDefect, level: Difficulty): void {
  const rx = (level === "advanced" ? 26 : level === "intermediate" ? 38 : 52) * d.scale;
  const ry = rx * (0.72 + (d.id % 4) * 0.05);
  const cos = Math.cos(d.orientation);
  const sin = Math.sin(d.orientation);
  const reach = Math.ceil(Math.max(rx, ry));
  for (let y = Math.floor(d.cy) - reach; y <= Math.ceil(d.cy) + reach; y++) {
    for (let x = Math.floor(d.cx) - reach; x <= Math.ceil(d.cx) + reach; x++) {
      if (!inside(s, x, y)) continue;
      const dx = x - d.cx;
      const dy = y - d.cy;
      const lx = (dx * cos + dy * sin) / rx;
      const ly = (-dx * sin + dy * cos) / ry;
      const r2 = lx * lx + ly * ly;
      if (r2 > 1) continue;
      const src = getRgb(s, x, y);
      const bowl = (1 - r2) ** 1.3;
      let tone = mix(src, { r: src.r * 0.45, g: src.g * 0.45, b: src.b * 0.48 }, bowl * 0.75);
      const rim = r2 > 0.55 && r2 < 0.92 && lx > 0.1;
      if (rim) tone = mix(tone, { r: 245, g: 244, b: 240 }, 0.7);
      setRgb(s, x, y, tone);
      if (r2 < 0.9) stampMask(s, x, y, d.id);
    }
  }
}

function paintCorrosion(s: Surface, d: PlannedDefect, level: Difficulty, material: string): void {
  const radius = (level === "advanced" ? 34 : level === "intermediate" ? 48 : 64) * d.scale;
  const patina = material === "copper";
  const reach = Math.ceil(radius);
  for (let y = Math.floor(d.cy) - reach; y <= Math.ceil(d.cy) + reach; y++) {
    for (let x = Math.floor(d.cx) - reach; x <= Math.ceil(d.cx) + reach; x++) {
      if (!inside(s, x, y)) continue;
      const dx = x - d.cx;
      const dy = y - d.cy;
      const dist = Math.hypot(dx, dy) / radius;
      if (dist > 1) continue;
      const n = fbm(x / (12 * d.scale + 1), y / (12 * d.scale + 1), 400 + d.id * 17);
      if (n < 0.38 + dist * 0.28) continue;
      const pit = n > 0.72;
      const color = patina
        ? pit
          ? { r: 36, g: 92, b: 84 }
          : { r: 78, g: 156, b: 132 }
        : pit
          ? { r: 92, g: 42, b: 24 }
          : { r: 186, g: 92, b: 42 };
      setRgb(s, x, y, color);
      stampMask(s, x, y, d.id);
    }
  }
}

function paintCrack(s: Surface, d: PlannedDefect, level: Difficulty, rng: () => number): void {
  const len = (level === "advanced" ? 90 : 130) * d.scale;
  const segments = 7;
  const points: { x: number; y: number }[] = [];
  const ang = d.orientation;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const wander = (rng() - 0.5) * 16 * d.scale * (i === 0 || i === segments ? 0.15 : 1);
    points.push({
      x: d.cx + Math.cos(ang) * (t - 0.5) * len + -Math.sin(ang) * wander,
      y: d.cy + Math.sin(ang) * (t - 0.5) * len + Math.cos(ang) * wander,
    });
  }
  if (level !== "basic") {
    const mid = points[3]!;
    const branch = (rng() - 0.5) * 36 * d.scale;
    points.push({ x: mid.x + branch, y: mid.y + 18 * d.scale });
  }
  strokePolyline(s, points, Math.max(1.6, 2.3 * d.scale), d.id, { r: 18, g: 16, b: 14 });
}

function paintDeformation(s: Surface, d: PlannedDefect): void {
  const rx = 58 * d.scale;
  const ry = 36 * d.scale;
  const reach = Math.ceil(Math.max(rx, ry));
  for (let y = Math.floor(d.cy) - reach; y <= Math.ceil(d.cy) + reach; y++) {
    for (let x = Math.floor(d.cx) - reach; x <= Math.ceil(d.cx) + reach; x++) {
      if (!inside(s, x, y)) continue;
      const nx = (x - d.cx) / rx;
      const ny = (y - d.cy) / ry;
      const r2 = nx * nx + ny * ny;
      if (r2 > 1) continue;
      const src = getRgb(s, x, y);
      const band = Math.sin(nx * 9 + ny);
      const tone =
        band > 0
          ? mix(src, { r: 240, g: 236, b: 228 }, 0.55 * (1 - r2))
          : mix(src, { r: 30, g: 28, b: 26 }, 0.45 * (1 - r2));
      setRgb(s, x, y, tone);
      if (r2 < 0.88) stampMask(s, x, y, d.id);
    }
  }
}

function paintMissing(s: Surface, d: PlannedDefect): void {
  const gap = 28 * d.scale;
  const missing = 2;
  for (let i = 0; i < 4; i++) {
    const x = Math.round(d.cx + (i - 1.5) * gap);
    const y = Math.round(d.cy);
    const present = i !== missing;
    const r = 10 * d.scale;
    const reach = Math.ceil(r + 3);
    for (let oy = -reach; oy <= reach; oy++) {
      for (let ox = -reach; ox <= reach; ox++) {
        const dist = Math.hypot(ox, oy);
        const ix = x + ox;
        const iy = y + oy;
        if (!inside(s, ix, iy) || dist > r + 2.5) continue;
        if (present) {
          if (dist <= r) {
            const src = getRgb(s, ix, iy);
            let tone = mix(src, { r: 214, g: 216, b: 218 }, 0.65);
            if (Math.abs(oy) < 1.4 * d.scale && Math.abs(ox) < r * 0.65) {
              tone = { r: 50, g: 52, b: 56 };
            }
            setRgb(s, ix, iy, tone);
          }
        } else if (dist <= r) {
          const rim = dist > r * 0.72;
          setRgb(s, ix, iy, rim ? { r: 210, g: 206, b: 196 } : { r: 22, g: 20, b: 18 });
          if (dist <= r * 0.92) stampMask(s, ix, iy, d.id);
        }
      }
    }
  }
}

function strokePolyline(
  s: Surface,
  points: { x: number; y: number }[],
  width: number,
  id: number,
  color: Rgb,
): void {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(len));
    for (let t = 0; t <= steps; t++) {
      const p = t / steps;
      const x = a.x + (b.x - a.x) * p;
      const y = a.y + (b.y - a.y) * p;
      const r = Math.ceil(width);
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (ox * ox + oy * oy > width * width) continue;
          const ix = Math.round(x + ox);
          const iy = Math.round(y + oy);
          setRgb(s, ix, iy, color);
          stampMask(s, ix, iy, id);
        }
      }
    }
  }
}

function enforceContrast(s: Surface, id: number, signature: Rgb): number {
  let ring = 0;
  let ringN = 0;
  let area = 0;
  const ys: number[] = [];
  const xs: number[] = [];
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      if (s.mask[y * s.w + x] === id) {
        area++;
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (area === 0) return 0;
  let minX = s.w;
  let minY = s.h;
  let maxX = 0;
  let maxY = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]!;
    const y = ys[i]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  minX = Math.max(0, minX - 8);
  maxX = Math.min(s.w - 1, maxX + 8);
  minY = Math.max(0, minY - 8);
  maxY = Math.min(s.h - 1, maxY + 8);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idHere = s.mask[y * s.w + x];
      if (idHere !== 0) continue;
      let near = false;
      for (let oy = -5; oy <= 5 && !near; oy += 2) {
        for (let ox = -5; ox <= 5; ox += 2) {
          const xx = x + ox;
          const yy = y + oy;
          if (inside(s, xx, yy) && s.mask[yy * s.w + xx] === id) {
            near = true;
            break;
          }
        }
      }
      if (near) {
        ring += lum(getRgb(s, x, y));
        ringN++;
      }
    }
  }
  const bg = ringN > 0 ? ring / ringN : 140;
  let diffSum = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]!;
    const y = ys[i]!;
    const src = getRgb(s, x, y);
    let tone = src;
    if (Math.abs(lum(src) - bg) < 46) {
      tone = lum(signature) > bg ? mix(src, signature, 0.75) : mix(src, signature, 0.8);
      if (Math.abs(lum(tone) - bg) < 46) {
        tone = lum(signature) > bg ? { r: 238, g: 236, b: 230 } : { r: 16, g: 14, b: 12 };
      }
      setRgb(s, x, y, tone);
    }
    diffSum += Math.abs(lum(tone) - bg);
  }
  return diffSum / area / 255;
}

function signatureFor(type: DefectType, material: string): Rgb {
  if (type === "scratch") return { r: 236, g: 238, b: 242 };
  if (type === "dent") return { r: 28, g: 26, b: 24 };
  if (type === "corrosion") {
    return material === "copper" ? { r: 64, g: 150, b: 128 } : { r: 184, g: 84, b: 36 };
  }
  if (type === "crack") return { r: 12, g: 10, b: 10 };
  if (type === "deformation") return { r: 242, g: 236, b: 220 };
  return { r: 14, g: 12, b: 12 };
}

function quadrantOf(cx: number, cy: number, w: number, h: number): Quadrant | null {
  const margin = Math.min(w, h) * 0.04;
  if (Math.abs(cx - w / 2) < margin || Math.abs(cy - h / 2) < margin) return null;
  const vert = cy < h / 2 ? "upper" : "lower";
  const horiz = cx < w / 2 ? "left" : "right";
  return `${vert}-${horiz}` as Quadrant;
}

function severityOf(area: number, w: number, h: number): MeasuredDefect["severity"] {
  const ratio = area / (w * h);
  if (ratio < 0.012) return "minor";
  if (ratio < 0.04) return "moderate";
  return "severe";
}

function measure(s: Surface, planned: PlannedDefect[]): MeasuredDefect[] {
  return planned.map((d) => {
    let minX = s.w;
    let minY = s.h;
    let maxX = -1;
    let maxY = -1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    for (let y = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++) {
        if (s.mask[y * s.w + x] !== d.id) continue;
        area++;
        sx += x;
        sy += y;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const cx = area ? sx / area : d.cx;
    const cy = area ? sy / area : d.cy;
    return {
      id: d.id,
      type: d.type,
      bbox: area ? [minX, minY, maxX, maxY] : [0, 0, 0, 0],
      area,
      severity: severityOf(area, s.w, s.h),
      centroid: { x: round1(cx), y: round1(cy) },
      quadrant: area ? quadrantOf(cx, cy, s.w, s.h) : null,
      orientation: Math.round((d.orientation * 180) / Math.PI),
      contrast: 0,
    };
  });
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function sceneLevel(defects: MeasuredDefect[], distractorCount: number): Difficulty {
  let score = 0;
  if (defects.length >= 4) score += 2;
  else if (defects.length >= 2) score += 1;
  const types = new Set(defects.map((d) => d.type)).size;
  if (types >= 3) score += 2;
  else if (types === 2) score += 1;
  const tiny = defects.filter((d) => d.area > 0 && d.area < 450).length;
  if (tiny >= 2) score += 2;
  else if (tiny === 1) score += 1;
  if (distractorCount > 0) score += 1;
  if (defects.some((d) => d.type === "scratch") && defects.some((d) => d.type === "crack")) {
    score += 2;
  }
  if (score <= 2) return "basic";
  if (score <= 5) return "intermediate";
  return "advanced";
}

function resolvedLevel(config: ScenarioConfig): Difficulty {
  if (config.difficultyTarget === "mixed") {
    const bucket = config.seed % 3;
    return bucket === 0 ? "basic" : bucket === 1 ? "intermediate" : "advanced";
  }
  return config.difficultyTarget;
}

export function renderScenario(config: ScenarioConfig): RenderOutput {
  const rng = mulberry32(config.seed >>> 0);
  const level = resolvedLevel(config);
  const s = surfaceOf(config.resolution, config.resolution);
  paintBackground(s, config, rng);
  const distractorCount = level === "basic" ? 0 : level === "intermediate" ? 1 : 2;
  paintDistractors(s, config, rng, distractorCount);
  const planned = planDefects(config, rng, chooseTypes(config, rng));
  for (const d of planned) {
    if (d.type === "corrosion") paintCorrosion(s, d, level, config.material);
    else if (d.type === "dent") paintDent(s, d, level);
    else if (d.type === "deformation") paintDeformation(s, d);
    else if (d.type === "scratch") paintScratch(s, d, level);
    else if (d.type === "crack") paintCrack(s, d, level, rng);
    else paintMissing(s, d);
    const contrast = enforceContrast(s, d.id, signatureFor(d.type, config.material));
    d.orientation = d.orientation;
    void contrast;
  }
  const defects = measure(s, planned);
  for (const d of defects) {
    d.contrast = round1(contrastOf(s, d.id) * 1000) / 1000;
  }
  return {
    width: s.w,
    height: s.h,
    rgba: s.rgba,
    mask: s.mask,
    defects,
    distractorCount,
  };
}

function contrastOf(s: Surface, id: number): number {
  let insideLum = 0;
  let insideN = 0;
  let ring = 0;
  let ringN = 0;
  for (let y = 1; y < s.h - 1; y++) {
    for (let x = 1; x < s.w - 1; x++) {
      const here = s.mask[y * s.w + x]!;
      if (here === id) {
        insideLum += lum(getRgb(s, x, y));
        insideN++;
      }
    }
  }
  if (!insideN) return 0;
  const samples = insideN;
  let seen = 0;
  for (let y = 1; y < s.h - 1 && seen < samples; y += 2) {
    for (let x = 1; x < s.w - 1 && seen < samples; x += 2) {
      if (s.mask[y * s.w + x] !== 0) continue;
      const near =
        s.mask[(y - 1) * s.w + x] === id ||
        s.mask[(y + 1) * s.w + x] === id ||
        s.mask[y * s.w + (x - 1)] === id ||
        s.mask[y * s.w + (x + 1)] === id;
      if (!near) continue;
      ring += lum(getRgb(s, x, y));
      ringN++;
      seen++;
    }
  }
  if (!ringN) return 0;
  return Math.abs(insideLum / insideN - ring / ringN) / 255;
}

export function maskChecksum(mask: Uint16Array): number {
  let h = 2166136261;
  for (let i = 0; i < mask.length; i++) {
    h ^= mask[i]!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function measureMask(
  mask: Uint16Array,
  width: number,
  height: number,
  defects: { id: number; type: DefectType }[],
): { id: number; type: DefectType; bbox: [number, number, number, number]; area: number }[] {
  return defects.map((defect) => {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let area = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (mask[y * width + x] !== defect.id) continue;
        area++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    return {
      id: defect.id,
      type: defect.type,
      bbox: (area ? [minX, minY, maxX, maxY] : [0, 0, 0, 0]) as [number, number, number, number],
      area,
    };
  });
}
