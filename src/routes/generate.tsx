import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { TaskCanvas } from "@/components/visionforge/task-canvas";
import { generateTask } from "@/lib/visionforge/generate";
import { starterConfigs, STARTER_DATASET } from "@/lib/visionforge/suite";
import { useVisionForge } from "@/lib/visionforge/store";
import {
  DEFECT_LABEL,
  DEFECT_TYPES,
  LIGHTING,
  MATERIALS,
  MATERIAL_LABEL,
  TEXTURES,
  type DefectType,
  type Difficulty,
  type LightingId,
  type MaterialId,
  type Resolution,
  type ScenarioConfig,
  type TaskRecord,
  type TextureId,
} from "@/lib/visionforge/types";

export const Route = createFileRoute("/generate")({
  component: GeneratePage,
});

interface FormState {
  material: MaterialId;
  lighting: LightingId;
  texture: TextureId;
  difficultyTarget: Difficulty | "mixed";
  defectTypes: DefectType[];
  defectCount: number;
  resolution: Resolution;
  seed: number;
  batch: number;
}

const INITIAL: FormState = {
  material: "stainless",
  lighting: "directional",
  texture: "brushed",
  difficultyTarget: "intermediate",
  defectTypes: ["scratch", "dent", "corrosion"],
  defectCount: 3,
  resolution: 512,
  seed: 12345,
  batch: 4,
};

function toConfig(form: FormState, seed: number): ScenarioConfig {
  return {
    material: form.material,
    lighting: form.lighting,
    texture: form.texture,
    difficultyTarget: form.difficultyTarget,
    defectTypes: form.defectTypes,
    defectCount: form.defectCount,
    resolution: form.resolution,
    seed,
    datasetId: "vf-benchmark",
  };
}

function GeneratePage() {
  const hydrated = useVisionForge((state) => state.hydrated);
  const tasks = useVisionForge((state) => state.tasks);
  const addTasks = useVisionForge((state) => state.addTasks);
  const [form, setForm] = useState<FormState>(INITIAL);
  const [preview, setPreview] = useState<TaskRecord | null>(null);
  const [saved, setSaved] = useState<TaskRecord[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPreview(generateTask(toConfig(INITIAL, INITIAL.seed), "VF-PREVIEW"));
  }, []);

  function patch(partial: Partial<FormState>) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function applyPreset(level: Difficulty) {
    if (level === "basic") {
      patch({
        difficultyTarget: "basic",
        defectCount: 1,
        defectTypes: ["dent", "scratch", "corrosion"],
        lighting: "even",
        texture: "brushed",
      });
      return;
    }
    if (level === "advanced") {
      patch({
        difficultyTarget: "advanced",
        defectCount: 4,
        defectTypes: ["scratch", "crack", "corrosion", "dent"],
        lighting: "raking",
        texture: "cast",
      });
      return;
    }
    patch({
      difficultyTarget: "intermediate",
      defectCount: 3,
      defectTypes: ["scratch", "dent", "corrosion"],
      lighting: "directional",
      texture: "brushed",
    });
  }

  async function previewOne() {
    setBusy(true);
    await wait();
    setPreview(generateTask(toConfig(form, form.seed), "VF-PREVIEW"));
    setBusy(false);
  }

  async function addStarter() {
    setBusy(true);
    await wait();
    const have = new Set(tasks.filter((task) => task.datasetId === STARTER_DATASET).map((task) => task.seed));
    const created = addTasks(starterConfigs().filter((item) => !have.has(item.seed)));
    setSaved(created);
    setPreview(created[0] ?? preview);
    setBusy(false);
  }

  async function commit() {
    if (form.defectTypes.length === 0) return;
    setBusy(true);
    await wait();
    const configs = Array.from({ length: form.batch }, (_, index) =>
      toConfig(form, (form.seed + index) >>> 0),
    );
    const created = addTasks(configs);
    setSaved(created);
    setPreview(created[0] ?? null);
    setBusy(false);
  }

  return (
    <>
      <PageHeader
        kicker="Scenario"
        title="Generate inspection tasks"
        lede="The same material, lighting, defect list, and seed rebuild the same plate, mask, and reference answers."
      />
      <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Panel className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(["basic", "intermediate", "advanced"] as const).map((level) => (
              <Button
                key={level}
                size="sm"
                variant={form.difficultyTarget === level ? "primary" : "surface"}
                onClick={() => applyPreset(level)}
              >
                {level}
              </Button>
            ))}
          </div>
          <label className="block text-sm">
            <span className="text-muted">Material</span>
            <select
              className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-fg"
              value={form.material}
              onChange={(event) => patch({ material: event.target.value as MaterialId })}
            >
              {MATERIALS.map((item) => (
                <option key={item} value={item}>
                  {MATERIAL_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-muted">Lighting</span>
            <select
              className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-fg"
              value={form.lighting}
              onChange={(event) => patch({ lighting: event.target.value as LightingId })}
            >
              {LIGHTING.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-muted">Texture</span>
            <select
              className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-fg"
              value={form.texture}
              onChange={(event) => patch({ texture: event.target.value as TextureId })}
            >
              {TEXTURES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend className="text-sm text-muted">Defect categories</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {DEFECT_TYPES.map((type) => {
                const on = form.defectTypes.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={on}
                    className={`h-10 rounded-md border px-3 text-sm ${on ? "border-brass bg-brass text-brass-ink" : "border-line bg-bg text-fg"}`}
                    onClick={() =>
                      patch({
                        defectTypes: on
                          ? form.defectTypes.filter((item) => item !== type)
                          : [...form.defectTypes, type],
                      })
                    }
                  >
                    {DEFECT_LABEL[type]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Defects"
              min={1}
              max={5}
              value={form.defectCount}
              onChange={(defectCount) => patch({ defectCount })}
            />
            <NumberField
              label="Batch"
              min={1}
              max={6}
              value={form.batch}
              onChange={(batch) => patch({ batch })}
            />
            <label className="block text-sm">
              <span className="text-muted">Resolution</span>
              <select
                className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 text-fg"
                value={form.resolution}
                onChange={(event) => patch({ resolution: Number(event.target.value) as Resolution })}
              >
                <option value={384}>384</option>
                <option value={512}>512</option>
                <option value={640}>640</option>
              </select>
            </label>
            <NumberField label="Seed" min={0} max={999999999} value={form.seed} onChange={(seed) => patch({ seed })} />
          </div>
          <div className="flex flex-col gap-2">
            <Button variant="surface" onClick={() => void previewOne()} disabled={!hydrated || busy || form.defectTypes.length === 0}>
              {busy ? "Working…" : "Preview one"}
            </Button>
            <Button onClick={() => void commit()} disabled={!hydrated || busy || form.defectTypes.length === 0}>
              {hydrated ? "Add batch to benchmark" : "Loading…"}
            </Button>
            <Button variant="ghost" onClick={() => void addStarter()} disabled={!hydrated || busy}>
              Add 12-task starter set
            </Button>
          </div>
          {form.defectTypes.length === 0 ? (
            <p className="text-sm text-muted">Select at least one defect category.</p>
          ) : null}
        </Panel>
        <div className="space-y-4">
          {preview ? (
            <Panel>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium">
                  {preview.taskId === "VF-PREVIEW" ? "Preview" : preview.taskId}
                </h2>
                <p className="font-mono text-xs text-muted">
                  seed {preview.seed} · {preview.difficulty} · {preview.validation.status.replaceAll("_", " ")}
                </p>
              </div>
              <TaskCanvas config={preview.config} defects={preview.defects} showBoxes />
              <p className="mt-3 text-sm text-muted">
                {preview.groundTruth.total_defects} defects ·{" "}
                {preview.defects.map((d) => DEFECT_LABEL[d.type]).join(", ") || "none painted"} ·{" "}
                {preview.questions.length} questions
              </p>
              {preview.validation.errors.length > 0 ? (
                <p className="mt-2 text-sm text-fg">{preview.validation.errors[0]}</p>
              ) : (
                <p className="mt-2 text-sm text-muted">
                  Reference decision under the stated inspection rule: {preview.groundTruth.pass_fail}.
                </p>
              )}
            </Panel>
          ) : (
            <Panel>
              <p className="text-sm text-muted">Preparing a plate…</p>
            </Panel>
          )}
          {saved.length > 0 ? (
            <Panel>
              <h2 className="text-base font-medium">Added to the benchmark</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {saved.map((task) => (
                  <li key={task.taskId} className="flex items-center justify-between gap-3">
                    <Link to="/tasks/$taskId" params={{ taskId: task.taskId }} className="font-mono text-brass">
                      {task.taskId}
                    </Link>
                    <span className="text-muted">
                      {task.difficulty} · {task.validation.status.replaceAll("_", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <input
        className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 font-mono text-fg"
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function wait() {
  return new Promise((resolve) => setTimeout(resolve, 30));
}
