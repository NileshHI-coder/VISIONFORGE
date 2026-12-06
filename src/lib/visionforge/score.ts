import type { AnswerType, AnswerValue, Question } from "./types.ts";

export const NAIVE_BASELINE = "naive-baseline";
export const LOCALIZATION_IOU_PASS = 0.4;

/** Fixed guesses that do not look at the plate. Used only as a scoring floor. */
export function naiveAnswer(question: Pick<Question, "answerType">): AnswerValue {
  switch (question.answerType) {
    case "integer":
      return 0;
    case "yes_no":
      return "no";
    case "pass_fail":
      return "pass";
    case "quadrant":
      return "upper-left";
    case "defect_type":
      return "scratch";
    case "above_below":
      return "above";
    case "category_list":
      return [];
    case "compound":
      return { total: 0, dominant: "scratch" };
    case "bbox_percent":
      return [0, 0, 10, 10];
  }
}

export interface ScoreResult {
  correct: boolean | null;
  method: string;
  iou?: number;
}

export function iouPercent(a: number[], b: number[]): number {
  const ax2 = a[2] ?? 0;
  const ay2 = a[3] ?? 0;
  const bx2 = b[2] ?? 0;
  const by2 = b[3] ?? 0;
  const x1 = Math.max(a[0] ?? 0, b[0] ?? 0);
  const y1 = Math.max(a[1] ?? 0, b[1] ?? 0);
  const x2 = Math.min(ax2, bx2);
  const y2 = Math.min(ay2, by2);
  const iw = Math.max(0, x2 - x1);
  const ih = Math.max(0, y2 - y1);
  const inter = iw * ih;
  const areaA = Math.max(0, ax2 - (a[0] ?? 0)) * Math.max(0, ay2 - (a[1] ?? 0));
  const areaB = Math.max(0, bx2 - (b[0] ?? 0)) * Math.max(0, by2 - (b[1] ?? 0));
  const union = areaA + areaB - inter;
  if (union <= 0) return 0;
  return inter / union;
}

function normToken(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\s+/g, " ");
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function asBBox(value: unknown): number[] | null {
  let source: unknown = value;
  if (typeof value === "string") {
    try {
      source = JSON.parse(value);
    } catch {
      const nums = value.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      source = nums;
    }
  }
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const rec = source as Record<string, unknown>;
    if ("bbox" in rec) return asBBox(rec.bbox);
    const x = asNumber(rec.left ?? rec.x1 ?? rec.x);
    const y = asNumber(rec.top ?? rec.y1 ?? rec.y);
    const r = asNumber(rec.right ?? rec.x2);
    const b = asNumber(rec.bottom ?? rec.y2);
    if (x !== null && y !== null && r !== null && b !== null) source = [x, y, r, b];
  }
  if (!Array.isArray(source) || source.length < 4) return null;
  let nums = source.slice(0, 4).map((item) => asNumber(item));
  if (nums.some((item) => item === null)) return null;
  let box = nums as number[];
  if (box.every((n) => n <= 1)) box = box.map((n) => n * 100);
  return box;
}

function categorySet(value: unknown): string[] | null {
  if (Array.isArray(value)) return value.map((item) => normToken(item).replaceAll(" ", "_")).sort();
  if (typeof value === "string") {
    return value
      .split(/,|and|\n/i)
      .map((item) => normToken(item).replaceAll(" ", "_"))
      .filter(Boolean)
      .sort();
  }
  return null;
}

export function scoreAnswer(question: Pick<Question, "answerType" | "expected">, modelAnswer: unknown): ScoreResult {
  const type: AnswerType = question.answerType;
  if (modelAnswer === undefined || modelAnswer === null || modelAnswer === "") {
    return { correct: null, method: "missing" };
  }

  if (type === "integer") {
    const n = asNumber(modelAnswer);
    if (n === null || !Number.isInteger(n)) return { correct: null, method: "unparsed_integer" };
    return { correct: n === question.expected, method: "exact_integer" };
  }

  if (type === "yes_no") {
    const token = normToken(modelAnswer);
    if (["yes", "true", "present"].includes(token)) {
      return { correct: question.expected === "yes", method: "yes_no" };
    }
    if (["no", "false", "absent"].includes(token)) {
      return { correct: question.expected === "no", method: "yes_no" };
    }
    return { correct: null, method: "unparsed_yes_no" };
  }

  if (type === "pass_fail") {
    const token = normToken(modelAnswer);
    if (token !== "pass" && token !== "fail") return { correct: null, method: "unparsed_pass_fail" };
    return { correct: token === question.expected, method: "pass_fail" };
  }

  if (type === "quadrant" || type === "defect_type" || type === "above_below") {
    const token = normToken(modelAnswer).replaceAll(" ", "-");
    const expected = normToken(question.expected).replaceAll(" ", "-");
    if (!token) return { correct: null, method: "unparsed_label" };
    const canonical = token.replaceAll("-", "_");
    const expectedCanon = expected.replaceAll("-", "_");
    if (type === "quadrant" || type === "above_below") {
      return { correct: token === expected, method: "exact_label" };
    }
    return { correct: canonical === expectedCanon, method: "exact_label" };
  }

  if (type === "category_list") {
    const got = categorySet(modelAnswer);
    const expected = categorySet(question.expected);
    if (!got || !expected) return { correct: null, method: "unparsed_categories" };
    return {
      correct: got.length === expected.length && got.every((item, i) => item === expected[i]),
      method: "category_set",
    };
  }

  if (type === "compound") {
    let source: unknown = modelAnswer;
    if (typeof modelAnswer === "string") {
      try {
        source = JSON.parse(modelAnswer);
      } catch {
        return { correct: null, method: "unparsed_compound" };
      }
    }
    if (!source || typeof source !== "object") return { correct: null, method: "unparsed_compound" };
    const rec = source as Record<string, unknown>;
    const total = asNumber(rec.total ?? rec.total_defects);
    const dominant = normToken(rec.dominant ?? rec.largest_type ?? rec.type).replaceAll(" ", "_");
    const expected = question.expected as { total: number; dominant: string };
    if (total === null || !dominant) return { correct: null, method: "unparsed_compound" };
    return {
      correct: total === expected.total && dominant === expected.dominant,
      method: "compound_fields",
    };
  }

  if (type === "bbox_percent") {
    const box = asBBox(modelAnswer);
    const expected = Array.isArray(question.expected) ? (question.expected as number[]) : null;
    if (!box || !expected) return { correct: null, method: "unparsed_bbox" };
    const overlap = iouPercent(box, expected);
    return {
      correct: overlap >= LOCALIZATION_IOU_PASS,
      method: "iou",
      iou: Math.round(overlap * 1000) / 1000,
    };
  }

  return { correct: null, method: "unsupported" };
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export function toJson(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((item) => toJson(item));
  if (typeof value === "object") {
    const out: { [key: string]: JsonValue } = {};
    for (const [key, item] of Object.entries(value)) out[key] = toJson(item);
    return out;
  }
  return null;
}

export function parseModelPayload(raw: string): {
  answers: { questionId: string; answer: JsonValue; explanation: string }[];
  error?: string;
} {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return { answers: [], error: "No JSON object in the model response." };
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const list = Array.isArray(parsed.answers) ? parsed.answers : [];
    const answers: { questionId: string; answer: JsonValue; explanation: string }[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const questionId = String(rec.question_id ?? rec.questionId ?? rec.id ?? "");
      if (!questionId) continue;
      answers.push({
        questionId,
        answer: toJson(rec.answer),
        explanation: typeof rec.explanation === "string" ? rec.explanation : "",
      });
    }
    if (answers.length === 0 && parsed.answer !== undefined) {
      return {
        answers: [
          {
            questionId: "",
            answer: toJson(parsed.answer),
            explanation: typeof parsed.explanation === "string" ? parsed.explanation : "",
          },
        ],
      };
    }
    return { answers };
  } catch {
    return { answers: [], error: "Model response was not valid JSON." };
  }
}

export interface RunItem {
  taskId: string;
  questionId: string;
  category: string;
  difficulty: string;
  defectTypes: string[];
  material: string;
  lighting: string;
  correct: boolean | null;
  method: string;
  iou?: number;
  expected: AnswerValue;
  modelAnswer: unknown;
  explanation: string;
  prompt: string;
}

export interface AnalyticsSummary {
  scored: number;
  correct: number;
  unscored: number;
  accuracy: number | null;
  byDifficulty: { name: string; accuracy: number; n: number }[];
  byCategory: { name: string; accuracy: number; n: number }[];
  byDefect: { name: string; accuracy: number; n: number }[];
  byLighting: { name: string; accuracy: number; n: number }[];
  failures: RunItem[];
}

function groupAccuracy(items: RunItem[], key: (item: RunItem) => string): { name: string; accuracy: number; n: number }[] {
  const buckets = new Map<string, { correct: number; n: number }>();
  for (const item of items) {
    if (item.correct === null) continue;
    const name = key(item);
    const bucket = buckets.get(name) ?? { correct: 0, n: 0 };
    bucket.n += 1;
    if (item.correct) bucket.correct += 1;
    buckets.set(name, bucket);
  }
  return [...buckets.entries()]
    .map(([name, bucket]) => ({
      name,
      n: bucket.n,
      accuracy: bucket.n ? Math.round((1000 * bucket.correct) / bucket.n) / 10 : 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function summarize(items: RunItem[]): AnalyticsSummary {
  const scoredItems = items.filter((item) => item.correct !== null);
  const correct = scoredItems.filter((item) => item.correct).length;
  return {
    scored: scoredItems.length,
    correct,
    unscored: items.length - scoredItems.length,
    accuracy: scoredItems.length ? Math.round((1000 * correct) / scoredItems.length) / 10 : null,
    byDifficulty: groupAccuracy(items, (item) => item.difficulty),
    byCategory: groupAccuracy(items, (item) => item.category),
    byDefect: groupAccuracy(items, (item) => item.defectTypes.slice().sort().join(" + ") || "none"),
    byLighting: groupAccuracy(items, (item) => item.lighting),
    failures: items.filter((item) => item.correct === false).slice(0, 12),
  };
}
