import type {
  AnswerValue,
  DefectType,
  Difficulty,
  GroundTruth,
  MeasuredDefect,
  Question,
} from "./types.ts";
import { DEFECT_LABEL, DEFECT_TYPES, INSPECTION_POLICY } from "./types.ts";

function countsOf(defects: MeasuredDefect[]): Record<DefectType, number> {
  const counts = Object.fromEntries(DEFECT_TYPES.map((t) => [t, 0])) as Record<DefectType, number>;
  for (const d of defects) counts[d.type] += 1;
  return counts;
}

export function buildGroundTruth(
  defects: MeasuredDefect[],
  width: number,
  height: number,
): GroundTruth {
  const counts = countsOf(defects);
  let largest: MeasuredDefect | null = null;
  const areaByType = new Map<DefectType, number>();
  for (const d of defects) {
    if (!largest || d.area > largest.area) largest = d;
    areaByType.set(d.type, (areaByType.get(d.type) ?? 0) + d.area);
  }
  let largestType: DefectType | null = null;
  let bestArea = -1;
  let tie = false;
  for (const [type, area] of areaByType) {
    if (area > bestArea + Math.max(8, (width * height) * 0.001)) {
      bestArea = area;
      largestType = type;
      tie = false;
    } else if (Math.abs(area - bestArea) <= Math.max(8, width * height * 0.001)) {
      tie = true;
    }
  }
  if (tie) largestType = null;
  const severe = defects.some((d) => d.severity === "severe");
  const fail = counts.corrosion > 0 || severe || defects.length > 2;
  return {
    total_defects: defects.length,
    scratch_count: counts.scratch,
    dent_count: counts.dent,
    corrosion_count: counts.corrosion,
    crack_count: counts.crack,
    deformation_count: counts.deformation,
    missing_component_count: counts.missing_component,
    counts,
    largest_defect_id: largest?.id ?? null,
    largest_type: largestType,
    pass_fail: fail ? "fail" : "pass",
    policy: INSPECTION_POLICY,
  };
}

function categories(defects: MeasuredDefect[]): DefectType[] {
  return DEFECT_TYPES.filter((t) => defects.some((d) => d.type === t));
}

function bboxPercent(d: MeasuredDefect, w: number, h: number): number[] {
  return [
    Math.round((1000 * d.bbox[0]) / w) / 10,
    Math.round((1000 * d.bbox[1]) / h) / 10,
    Math.round((1000 * (d.bbox[2] + 1)) / w) / 10,
    Math.round((1000 * (d.bbox[3] + 1)) / h) / 10,
  ];
}

function spatialPair(defects: MeasuredDefect[]): {
  a: MeasuredDefect;
  b: MeasuredDefect;
  relation: "above" | "below";
} | null {
  let best: { a: MeasuredDefect; b: MeasuredDefect; relation: "above" | "below"; score: number } | null =
    null;
  for (const a of defects) {
    for (const b of defects) {
      if (a.id === b.id) continue;
      const dy = b.centroid.y - a.centroid.y;
      const dx = b.centroid.x - a.centroid.x;
      if (Math.abs(dy) < 48 || Math.abs(dy) < Math.abs(dx) * 0.8) continue;
      const score = Math.abs(dy) - Math.abs(dx);
      if (!best || score > best.score) {
        best = { a, b, relation: dy > 0 ? "below" : "above", score };
      }
    }
  }
  return best ? { a: best.a, b: best.b, relation: best.relation } : null;
}

function label(type: DefectType): string {
  return DEFECT_LABEL[type].toLowerCase();
}

export function computeExpected(
  templateId: string,
  params: Record<string, string | number>,
  defects: MeasuredDefect[],
  gt: GroundTruth,
  width: number,
  height: number,
): AnswerValue | null {
  if (templateId === "categories") return categories(defects);
  if (templateId === "corrosion_present") return gt.corrosion_count > 0 ? "yes" : "no";
  if (templateId === "total_count") return gt.total_defects;
  if (templateId === "type_count") {
    const type = String(params.type) as DefectType;
    return gt.counts[type] ?? 0;
  }
  if (templateId === "quadrant") {
    const id = Number(params.defectId);
    return defects.find((d) => d.id === id)?.quadrant ?? null;
  }
  if (templateId === "largest_type") return gt.largest_type;
  if (templateId === "spatial") {
    const pair = spatialPair(defects);
    if (!pair) return null;
    if (pair.a.id !== Number(params.a) || pair.b.id !== Number(params.b)) return null;
    return pair.relation;
  }
  if (templateId === "compound") {
    if (!gt.largest_type) return null;
    return { total: gt.total_defects, dominant: gt.largest_type };
  }
  if (templateId === "quality") return gt.pass_fail;
  if (templateId === "bbox") {
    const id = Number(params.defectId);
    const d = defects.find((item) => item.id === id);
    if (!d || d.area <= 0) return null;
    return bboxPercent(d, width, height);
  }
  return null;
}

export function buildQuestions(
  defects: MeasuredDefect[],
  gt: GroundTruth,
  level: Difficulty,
  width: number,
  height: number,
): Question[] {
  const questions: Question[] = [];
  const push = (
    templateId: string,
    category: Question["category"],
    answerType: Question["answerType"],
    prompt: string,
    params: Record<string, string | number>,
  ) => {
    const expected = computeExpected(templateId, params, defects, gt, width, height);
    if (expected === null || expected === undefined) return;
    if (Array.isArray(expected) && expected.length === 0) return;
    questions.push({
      id: `q${questions.length + 1}`,
      category,
      templateId,
      prompt,
      answerType,
      expected,
      params,
    });
  };

  push(
    "total_count",
    "counting",
    "integer",
    "How many defects are visible on this surface?",
    {},
  );
  push(
    "categories",
    "classification",
    "category_list",
    "Which defect categories are visible? Name every category that is actually present.",
    {},
  );
  push(
    "corrosion_present",
    "classification",
    "yes_no",
    "Is corrosion visible on this surface?",
    {},
  );

  const counted = [...new Set(defects.map((d) => d.type))];
  const typeForCount = counted[0];
  if (typeForCount) {
    push(
      "type_count",
      "counting",
      "integer",
      `How many ${label(typeForCount)} defects are visible?`,
      { type: typeForCount },
    );
  }

  if (level !== "basic") {
    const located = defects.find((d) => d.quadrant && defects.filter((o) => o.type === d.type).length === 1);
    if (located?.quadrant) {
      push(
        "quadrant",
        "localization",
        "quadrant",
        `Which quadrant contains the ${label(located.type)}? Answer upper-left, upper-right, lower-left, or lower-right.`,
        { defectId: located.id },
      );
    }
    if (gt.largest_type && new Set(defects.map((d) => d.type)).size > 1) {
      push(
        "largest_type",
        "comparison",
        "defect_type",
        "Which defect category has the largest combined affected area?",
        {},
      );
    }
    const pair = spatialPair(defects);
    if (pair && pair.a.type !== pair.b.type) {
      push(
        "spatial",
        "spatial",
        "above_below",
        `Is the ${label(pair.b.type)} above or below the ${label(pair.a.type)}?`,
        { a: pair.a.id, b: pair.b.id },
      );
    }
    push(
      "quality",
      "quality",
      "pass_fail",
      `Inspection rule: ${INSPECTION_POLICY} Should this surface pass or fail?`,
      {},
    );
  } else {
    const located = defects.find((d) => d.quadrant);
    if (located?.quadrant) {
      push(
        "quadrant",
        "localization",
        "quadrant",
        `Which quadrant contains the ${label(located.type)}? Answer upper-left, upper-right, lower-left, or lower-right.`,
        { defectId: located.id },
      );
    }
  }

  if (level === "advanced") {
    push(
      "compound",
      "multi_step",
      "compound",
      "How many defects are visible, and which category has the largest total affected area? Use keys total and dominant.",
      {},
    );
    const boxed = [...defects].sort((a, b) => b.area - a.area)[0];
    if (boxed && boxed.area > 0) {
      push(
        "bbox",
        "localization",
        "bbox_percent",
        `Estimate the bounding box of the largest defect (${label(boxed.type)}) as percentages of image width and height, ordered left, top, right, bottom, each from 0 to 100.`,
        { defectId: boxed.id },
      );
    }
  }

  return questions;
}
