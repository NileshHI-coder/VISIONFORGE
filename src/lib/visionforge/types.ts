export const GENERATOR_VERSION = 1;

export const MATERIALS = [
  "stainless",
  "aluminium",
  "iron",
  "copper",
  "galvanized",
] as const;
export type MaterialId = (typeof MATERIALS)[number];

export const LIGHTING = ["even", "directional", "low", "harsh", "raking"] as const;
export type LightingId = (typeof LIGHTING)[number];

export const TEXTURES = ["brushed", "cast", "polished"] as const;
export type TextureId = (typeof TEXTURES)[number];

export const DEFECT_TYPES = [
  "scratch",
  "dent",
  "corrosion",
  "crack",
  "deformation",
  "missing_component",
] as const;
export type DefectType = (typeof DEFECT_TYPES)[number];

export const DIFFICULTIES = ["basic", "intermediate", "advanced"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const RESOLUTIONS = [384, 512, 640] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export type Quadrant = "upper-left" | "upper-right" | "lower-left" | "lower-right";

export type QuestionCategory =
  | "classification"
  | "counting"
  | "localization"
  | "comparison"
  | "spatial"
  | "multi_step"
  | "quality";

export type AnswerType =
  | "integer"
  | "yes_no"
  | "category_list"
  | "defect_type"
  | "quadrant"
  | "above_below"
  | "pass_fail"
  | "bbox_percent"
  | "compound";

export type AnswerValue =
  | number
  | string
  | boolean
  | string[]
  | number[]
  | { total: number; dominant: string };

export interface ScenarioConfig {
  material: MaterialId;
  lighting: LightingId;
  texture: TextureId;
  difficultyTarget: Difficulty | "mixed";
  defectTypes: DefectType[];
  defectCount: number;
  resolution: Resolution;
  seed: number;
  datasetId: string;
}

export interface MeasuredDefect {
  id: number;
  type: DefectType;
  bbox: [number, number, number, number];
  area: number;
  severity: "minor" | "moderate" | "severe";
  centroid: { x: number; y: number };
  quadrant: Quadrant | null;
  orientation: number;
  contrast: number;
}

export interface GroundTruth {
  total_defects: number;
  scratch_count: number;
  dent_count: number;
  corrosion_count: number;
  crack_count: number;
  deformation_count: number;
  missing_component_count: number;
  counts: Record<DefectType, number>;
  largest_defect_id: number | null;
  largest_type: DefectType | null;
  pass_fail: "pass" | "fail";
  policy: string;
}

export interface Question {
  id: string;
  category: QuestionCategory;
  templateId: string;
  prompt: string;
  answerType: AnswerType;
  expected: AnswerValue;
  params: Record<string, string | number>;
}

export interface ValidationCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export type ValidationStatus = "passed" | "failed" | "requires_human_review";

export interface ValidationReport {
  status: ValidationStatus;
  checks: ValidationCheck[];
  errors: string[];
  minContrast: number;
}

export interface ReviewDecision {
  decision: "accept" | "reject";
  reason: string;
  at: number;
}

export interface TaskRecord {
  taskId: string;
  datasetId: string;
  generatorVersion: number;
  createdAt: number;
  seed: number;
  config: ScenarioConfig;
  difficulty: Difficulty;
  difficultyTarget: Difficulty | "mixed";
  width: number;
  height: number;
  imageFile: string;
  maskChecksum: number;
  distractorCount: number;
  defects: MeasuredDefect[];
  groundTruth: GroundTruth;
  questions: Question[];
  validation: ValidationReport;
  review?: ReviewDecision;
}

export interface RenderOutput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  mask: Uint16Array;
  defects: MeasuredDefect[];
  distractorCount: number;
}

export const INSPECTION_POLICY =
  "Fail the surface if any corrosion is visible, if any defect is severe, or if more than 2 defects are visible. Otherwise pass.";

export const DEFECT_LABEL: Record<DefectType, string> = {
  scratch: "Scratch",
  dent: "Dent",
  corrosion: "Corrosion",
  crack: "Crack",
  deformation: "Deformation",
  missing_component: "Missing component",
};

export const MATERIAL_LABEL: Record<MaterialId, string> = {
  stainless: "Stainless steel",
  aluminium: "Aluminium",
  iron: "Iron",
  copper: "Copper",
  galvanized: "Galvanized steel",
};
