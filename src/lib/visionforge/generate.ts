import { buildGroundTruth, buildQuestions } from "./questions.ts";
import { maskChecksum, renderScenario, sceneLevel } from "./raster.ts";
import type { RenderOutput, ScenarioConfig, TaskRecord } from "./types.ts";
import { GENERATOR_VERSION } from "./types.ts";
import { validateTask } from "./validate.ts";

const rasterCache = new Map<string, RenderOutput>();

export function configKey(config: ScenarioConfig): string {
  return [
    config.material,
    config.lighting,
    config.texture,
    config.difficultyTarget,
    [...config.defectTypes].sort().join("|"),
    config.defectCount,
    config.resolution,
    config.seed >>> 0,
    config.datasetId,
  ].join("~");
}

export function getRaster(config: ScenarioConfig): RenderOutput {
  const key = configKey(config);
  const hit = rasterCache.get(key);
  if (hit) return hit;
  const raster = renderScenario(config);
  rasterCache.set(key, raster);
  return raster;
}

export function generateTask(config: ScenarioConfig, taskId = "VF-UNASSIGNED"): TaskRecord {
  const normalized = normalizeConfig(config);
  const raster = getRaster(normalized);
  const defects = raster.defects.filter((d) => d.area > 0);
  const difficulty = sceneLevel(defects, raster.distractorCount);
  const groundTruth = buildGroundTruth(defects, raster.width, raster.height);
  const questions = buildQuestions(defects, groundTruth, difficulty, raster.width, raster.height);
  const draft: TaskRecord = {
    taskId,
    datasetId: normalized.datasetId,
    generatorVersion: GENERATOR_VERSION,
    createdAt: 0,
    seed: normalized.seed >>> 0,
    config: normalized,
    difficulty,
    difficultyTarget: normalized.difficultyTarget,
    width: raster.width,
    height: raster.height,
    imageFile: `${taskId}.png`,
    maskChecksum: maskChecksum(raster.mask),
    distractorCount: raster.distractorCount,
    defects,
    groundTruth,
    questions,
    validation: {
      status: "failed",
      checks: [],
      errors: ["not validated"],
      minContrast: 0,
    },
  };
  draft.validation = validateTask(draft, raster);
  return draft;
}

export function normalizeConfig(config: ScenarioConfig): ScenarioConfig {
  const defectTypes = (config.defectTypes.length > 0
    ? config.defectTypes
    : ["scratch", "dent", "corrosion"]
  ).slice().sort() as ScenarioConfig["defectTypes"];
  const resolution = config.resolution === 384 || config.resolution === 640 ? config.resolution : 512;
  return {
    ...config,
    defectTypes,
    defectCount: Math.max(1, Math.min(5, Math.round(config.defectCount || 1))),
    resolution,
    seed: config.seed >>> 0,
    datasetId: config.datasetId || "vf-benchmark",
  };
}
