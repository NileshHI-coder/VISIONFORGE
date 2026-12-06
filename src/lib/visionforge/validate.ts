import { buildGroundTruth, computeExpected } from "./questions.ts";
import { measureMask } from "./raster.ts";
import type { RenderOutput, TaskRecord, ValidationCheck, ValidationReport } from "./types.ts";

function check(name: string, pass: boolean, detail: string): ValidationCheck {
  return { name, pass, detail };
}

export function validateTask(task: TaskRecord, raster: RenderOutput): ValidationReport {
  const checks: ValidationCheck[] = [];
  const errors: string[] = [];
  const fail = (name: string, detail: string) => {
    checks.push(check(name, false, detail));
    errors.push(`${name}: ${detail}`);
  };
  const ok = (name: string, detail: string) => checks.push(check(name, true, detail));

  if (raster.width !== task.width || raster.height !== task.height) {
    fail("image dimensions", `Expected ${task.width}×${task.height}, raster is ${raster.width}×${raster.height}.`);
  } else if (raster.rgba.length !== task.width * task.height * 4) {
    fail("image buffer", "RGBA buffer length does not match the image dimensions.");
  } else {
    ok("image dimensions", `${task.width}×${task.height} RGBA buffer is complete.`);
  }

  if (raster.mask.length !== raster.width * raster.height) {
    fail("segmentation mask", "Mask length does not match the image dimensions.");
  } else {
    ok("segmentation mask", "Mask dimensions match the image.");
  }

  const visible = task.defects.filter((d) => d.area > 0);
  if (visible.length === 0) {
    fail("defect visibility", "No defect pixels were painted.");
  } else {
    ok("defect presence", `${visible.length} defect region(s) have mask pixels.`);
  }

  const measured = measureMask(raster.mask, raster.width, raster.height, task.defects);
  let boxesOk = true;
  let areasOk = true;
  let boundsOk = true;
  for (const defect of task.defects) {
    const again = measured.find((m) => m.id === defect.id);
    if (!again) {
      boxesOk = false;
      areasOk = false;
      continue;
    }
    if (again.area !== defect.area) areasOk = false;
    if (again.bbox.join(",") !== defect.bbox.join(",")) boxesOk = false;
    const [x1, y1, x2, y2] = defect.bbox;
    if (defect.area > 0 && (x1 < 0 || y1 < 0 || x2 >= task.width || y2 >= task.height || x2 < x1 || y2 < y1)) {
      boundsOk = false;
    }
  }
  if (boxesOk) ok("bounding boxes", "Stored boxes match the segmentation mask.");
  else fail("bounding boxes", "At least one bounding box does not match the mask.");
  if (areasOk) ok("defect areas", "Stored areas match mask pixel counts.");
  else fail("defect areas", "At least one area does not match the mask.");
  if (boundsOk) ok("coordinate bounds", "Every box lies inside the image.");
  else fail("coordinate bounds", "A bounding box is outside the image or inverted.");

  const recomputed = buildGroundTruth(task.defects, task.width, task.height);
  if (recomputed.total_defects !== task.groundTruth.total_defects) {
    fail("defect count", `Metadata says ${task.groundTruth.total_defects}, annotations say ${recomputed.total_defects}.`);
  } else {
    ok("defect count", "Total count matches annotations.");
  }

  const countKeys = [
    "scratch_count",
    "dent_count",
    "corrosion_count",
    "crack_count",
    "deformation_count",
    "missing_component_count",
  ] as const;
  const countsMatch = countKeys.every((key) => task.groundTruth[key] === recomputed[key]);
  if (countsMatch) ok("category counts", "Per-category counts match annotations.");
  else fail("category counts", "A category count does not match annotations.");

  if (task.groundTruth.pass_fail === recomputed.pass_fail) {
    ok("inspection decision", `Reference decision is ${recomputed.pass_fail}.`);
  } else {
    fail("inspection decision", "Pass/fail does not follow the inspection policy.");
  }

  let minContrast = 1;
  let contrastOk = true;
  for (const defect of task.defects) {
    minContrast = Math.min(minContrast, defect.contrast);
    if (defect.area < 40) {
      contrastOk = false;
      fail("defect size", `${defect.type} #${defect.id} covers only ${defect.area} pixels.`);
    }
    if (defect.contrast < 0.08) {
      contrastOk = false;
      fail("visibility contrast", `${defect.type} #${defect.id} contrast ${defect.contrast.toFixed(3)} is below 0.08.`);
    }
  }
  if (contrastOk && task.defects.length > 0) {
    ok("visibility", `Minimum contrast is ${minContrast.toFixed(3)}.`);
  }

  if (task.questions.length === 0) {
    fail("questions", "No visual questions were produced.");
  } else {
    ok("questions", `${task.questions.length} questions were produced.`);
  }

  let answersOk = true;
  for (const question of task.questions) {
    const expected = computeExpected(
      question.templateId,
      question.params,
      task.defects,
      task.groundTruth,
      task.width,
      task.height,
    );
    if (JSON.stringify(expected) !== JSON.stringify(question.expected)) {
      answersOk = false;
      fail("reference answer", `${question.id} does not match an independent recalculation.`);
    }
    if (typeof question.expected === "string" && question.answerType === "quadrant") {
      const instructions = question.prompt.toLowerCase().split("answer upper-left")[0] ?? question.prompt;
      if (instructions.includes(question.expected)) {
        answersOk = false;
        fail("question wording", `${question.id} reveals its quadrant.`);
      }
    }
  }
  if (answersOk && task.questions.length > 0) {
    ok("reference answers", "Every stored answer matches an independent recalculation.");
  }

  const hardFail = checks.some((item) => !item.pass);
  let status: ValidationReport["status"] = "passed";
  if (hardFail) status = "failed";
  else if (minContrast < 0.12) status = "requires_human_review";

  return { status, checks, errors, minContrast: Number.isFinite(minContrast) ? minContrast : 0 };
}

export interface NegativeCase {
  name: string;
  detected: boolean;
  detail: string;
}

export function runNegativeTests(task: TaskRecord, raster: RenderOutput): NegativeCase[] {
  const expectFail = (name: string, mutated: TaskRecord, nextRaster: RenderOutput): NegativeCase => {
    const report = validateTask(mutated, nextRaster);
    return {
      name,
      detected: report.status === "failed",
      detail: report.errors[0] ?? report.status,
    };
  };

  const badBox: TaskRecord = structuredClone(task);
  if (badBox.defects[0]) badBox.defects[0].bbox = [1, 1, 3, 3];
  const badCount: TaskRecord = structuredClone(task);
  badCount.groundTruth = { ...badCount.groundTruth, total_defects: task.groundTruth.total_defects + 9 };
  const badArea: TaskRecord = structuredClone(task);
  if (badArea.defects[0]) badArea.defects[0].area = Math.max(0, badArea.defects[0].area - 50);
  const missingMask: RenderOutput = {
    ...raster,
    mask: new Uint16Array(raster.mask.length),
  };
  const removed: RenderOutput = {
    ...raster,
    rgba: new Uint8ClampedArray(raster.rgba),
    mask: new Uint16Array(raster.mask.length),
  };
  const brokenImage: TaskRecord = { ...task, width: 0, height: 0 };
  const brokenRaster: RenderOutput = { ...raster, width: 0, height: 0, rgba: new Uint8ClampedArray(), mask: new Uint16Array() };

  return [
    expectFail("incorrect bounding box", badBox, raster),
    expectFail("incorrect defect count", badCount, raster),
    expectFail("incorrect defect area", badArea, raster),
    expectFail("missing segmentation mask", task, missingMask),
    expectFail("removed defect overlay", task, removed),
    expectFail("missing image", brokenImage, brokenRaster),
  ];
}
