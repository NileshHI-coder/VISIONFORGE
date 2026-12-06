import type { EvalRun } from "./store.ts";
import type { TaskRecord } from "./types.ts";
import { GENERATOR_VERSION } from "./types.ts";

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function researcherDataset(tasks: TaskRecord[]) {
  return {
    dataset_id: tasks[0]?.datasetId ?? "vf-benchmark",
    generator_version: GENERATOR_VERSION,
    task_count: tasks.length,
    note: "Researcher export. Reference answers were calculated from segmentation masks, not from a model.",
    tasks: tasks.map((task) => ({
      task_id: task.taskId,
      difficulty: task.difficulty,
      image: task.imageFile,
      seed: task.seed,
      image_dimensions: { width: task.width, height: task.height },
      material: task.config.material,
      lighting: task.config.lighting,
      texture: task.config.texture,
      mask_checksum: task.maskChecksum,
      defects: task.defects,
      ground_truth: task.groundTruth,
      questions: task.questions,
      validation: task.validation,
      review: task.review ?? null,
    })),
  };
}

export function modelInputPack(tasks: TaskRecord[]) {
  return {
    dataset_id: tasks[0]?.datasetId ?? "vf-benchmark",
    note: "Questions and image seeds only. Reference answers, boxes, and masks are omitted so this file can be shown to a model.",
    tasks: tasks.map((task) => ({
      task_id: task.taskId,
      image: task.imageFile,
      questions: task.questions.map((q) => ({
        id: q.id,
        category: q.category,
        prompt: q.prompt,
        answer_type: q.answerType,
      })),
    })),
  };
}

export function tasksCsv(tasks: TaskRecord[]): string {
  const header = [
    "task_id",
    "seed",
    "difficulty",
    "material",
    "lighting",
    "validation",
    "review",
    "defect_count",
    "categories",
    "question_count",
  ];
  const rows = tasks.map((task) =>
    [
      task.taskId,
      task.seed,
      task.difficulty,
      task.config.material,
      task.config.lighting,
      task.validation.status,
      task.review?.decision ?? "",
      task.groundTruth.total_defects,
      task.defects.map((d) => d.type).join("|"),
      task.questions.length,
    ].join(","),
  );
  return [header.join(","), ...rows].join("\n");
}

export function evaluationReport(run: EvalRun | undefined, tasks: TaskRecord[]) {
  return {
    generated_at: new Date().toISOString(),
    sample_note: "Metrics below are calculated only from stored model responses. Empty runs are not filled in.",
    tasks_in_benchmark: tasks.length,
    run: run ?? null,
  };
}
