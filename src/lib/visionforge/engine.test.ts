import assert from "node:assert/strict";
import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import { generateTask, getRaster } from "./generate.ts";
import { maskChecksum } from "./raster.ts";
import { iouPercent, naiveAnswer, scoreAnswer } from "./score.ts";
import type { ScenarioConfig } from "./types.ts";
import { runNegativeTests } from "./validate.ts";
import { starterConfigs } from "./suite.ts";
import { DEFECT_TYPES } from "./types.ts";

function config(overrides: Partial<ScenarioConfig> = {}): ScenarioConfig {
  return {
    material: "stainless",
    lighting: "raking",
    texture: "brushed",
    difficultyTarget: "intermediate",
    defectTypes: ["scratch", "dent", "corrosion"],
    defectCount: 3,
    resolution: 384,
    seed: 12345,
    datasetId: "vf-benchmark",
    ...overrides,
  };
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const kind = Buffer.from(type);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(Number(crc32(Buffer.concat([kind, data]))) >>> 0);
  return Buffer.concat([length, kind, data, checksum]);
}

function writePng(path: string, rgba: Uint8ClampedArray, width: number, height: number): void {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, row + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(path, png);
}

describe("visionforge generator", () => {
  it("paints scratch, dent, and corrosion with mask-aligned boxes", () => {
    const task = generateTask(config());
    const types = task.defects.map((d) => d.type).sort();
    assert.deepEqual(types, ["corrosion", "dent", "scratch"]);
    assert.equal(task.groundTruth.total_defects, 3);
    assert.equal(task.groundTruth.scratch_count, 1);
    assert.equal(task.groundTruth.dent_count, 1);
    assert.equal(task.groundTruth.corrosion_count, 1);
    assert.ok(task.questions.length >= 3);
    assert.equal(task.validation.status === "failed", false, task.validation.errors.join("; "));
    for (const defect of task.defects) {
      assert.ok(defect.area > 40, `${defect.type} area ${defect.area}`);
      assert.ok(defect.contrast >= 0.08, `${defect.type} contrast ${defect.contrast}`);
      const [x1, y1, x2, y2] = defect.bbox;
      assert.ok(x2 > x1 && y2 > y1);
      assert.ok(x1 >= 0 && y1 >= 0 && x2 < task.width && y2 < task.height);
    }
  });

  it("reproduces the same mask and answers from the same seed", () => {
    const a = generateTask(config({ seed: 99 }));
    const b = generateTask(config({ seed: 99 }));
    assert.equal(a.maskChecksum, b.maskChecksum);
    assert.deepEqual(a.defects, b.defects);
    assert.deepEqual(a.groundTruth, b.groundTruth);
    assert.deepEqual(a.questions, b.questions);
    const raster = getRaster(config({ seed: 99 }));
    assert.equal(maskChecksum(raster.mask), a.maskChecksum);
  });

  it("changes the image when the seed changes", () => {
    const a = generateTask(config({ seed: 3 }));
    const b = generateTask(config({ seed: 4 }));
    assert.notEqual(a.maskChecksum, b.maskChecksum);
  });

  it("detects corrupted tasks", () => {
    const task = generateTask(config({ seed: 7 }));
    const raster = getRaster(config({ seed: 7 }));
    const cases = runNegativeTests(task, raster);
    assert.equal(cases.length, 6);
    for (const item of cases) {
      assert.equal(item.detected, true, `${item.name} was not detected (${item.detail})`);
    }
  });

  it("assigns difficulty from the scene, not at random", () => {
    const basic = generateTask(
      config({
        difficultyTarget: "basic",
        defectTypes: ["dent"],
        defectCount: 1,
        lighting: "even",
        seed: 11,
      }),
    );
    const advanced = generateTask(
      config({
        difficultyTarget: "advanced",
        defectTypes: ["scratch", "crack", "corrosion", "dent"],
        defectCount: 4,
        seed: 11,
      }),
    );
    assert.equal(basic.difficulty, "basic");
    assert.equal(advanced.difficulty, "advanced");
    assert.ok(advanced.questions.some((q) => q.category === "multi_step" || q.category === "quality"));
  });

  it("scores exact answers and IoU without substring tricks", () => {
    assert.equal(scoreAnswer({ answerType: "integer", expected: 2 }, 2).correct, true);
    assert.equal(scoreAnswer({ answerType: "integer", expected: 2 }, "two").correct, null);
    assert.equal(scoreAnswer({ answerType: "yes_no", expected: "yes" }, "yes").correct, true);
    assert.equal(
      scoreAnswer({ answerType: "category_list", expected: ["dent", "scratch"] }, "scratch, dent").correct,
      true,
    );
    const overlap = iouPercent([0, 0, 50, 50], [0, 0, 50, 50]);
    assert.equal(overlap, 1);
    const partial = scoreAnswer(
      { answerType: "bbox_percent", expected: [10, 10, 40, 40] },
      [12, 12, 38, 38],
    );
    assert.equal(partial.correct, true);
    assert.ok((partial.iou ?? 0) > 0.4);
    const miss = scoreAnswer({ answerType: "bbox_percent", expected: [0, 0, 10, 10] }, [80, 80, 90, 90]);
    assert.equal(miss.correct, false);
  });

  it("writes a sample plate for visual inspection", () => {
    const sample = config({ resolution: 512, seed: 12345 });
    const task = generateTask(sample);
    const raster = getRaster(sample);
    writePng("/workspace/screenshots/visionforge-sample.png", raster.rgba, raster.width, raster.height);
    const overlay = new Uint8ClampedArray(raster.rgba);
    const colors: Record<number, [number, number, number]> = {
      1: [80, 180, 255],
      2: [255, 196, 64],
      3: [255, 96, 72],
    };
    for (let i = 0; i < raster.mask.length; i++) {
      const id = raster.mask[i]!;
      if (!id) continue;
      const tint = colors[id] ?? [255, 255, 255];
      const o = i * 4;
      overlay[o] = (overlay[o]! + tint[0]) / 2;
      overlay[o + 1] = (overlay[o + 1]! + tint[1]) / 2;
      overlay[o + 2] = (overlay[o + 2]! + tint[2]) / 2;
    }
    writePng("/workspace/screenshots/visionforge-mask.png", overlay, raster.width, raster.height);
    assert.equal(task.validation.status === "failed", false, task.validation.errors.join("; "));
  });

  it("builds a varied starter suite that validates", () => {
    const tasks = starterConfigs().map((item) => generateTask(item));
    assert.equal(tasks.length, 12);
    const levels = [...new Set(tasks.map((task) => task.difficulty))].sort();
    assert.deepEqual(levels, ["advanced", "basic", "intermediate"]);
    const painted = new Set(tasks.flatMap((task) => task.defects.map((defect) => defect.type)));
    for (const type of DEFECT_TYPES) {
      assert.equal(painted.has(type), true, `missing ${type}`);
    }
    for (const task of tasks) {
      assert.notEqual(task.validation.status, "failed", `${task.seed} ${task.validation.errors.join("; ")}`);
      assert.ok(task.questions.some((question) => question.category === "counting"));
    }
    const advanced = tasks.filter((task) => task.difficulty === "advanced");
    assert.ok(advanced.some((task) => task.questions.some((question) => question.category === "multi_step")));
    const mid = tasks.filter((task) => task.difficulty === "intermediate");
    assert.ok(mid.some((task) => task.questions.some((question) => question.category === "quality")));
  });

  it("naive baseline misses a real plate", () => {
    const task = generateTask(config());
    let scored = 0;
    let correct = 0;
    for (const question of task.questions) {
      const result = scoreAnswer(question, naiveAnswer(question));
      if (result.correct === null) continue;
      scored += 1;
      if (result.correct) correct += 1;
    }
    assert.ok(scored >= 3);
    assert.ok(correct < scored);
  });
});
