import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { generateTask, getRaster } from "@/lib/visionforge/generate";
import { useVisionForge } from "@/lib/visionforge/store";
import type { ScenarioConfig } from "@/lib/visionforge/types";
import { runNegativeTests, type NegativeCase } from "@/lib/visionforge/validate";

export const Route = createFileRoute("/validation")({
  component: ValidationPage,
});

const PROBE: ScenarioConfig = {
  material: "stainless",
  lighting: "raking",
  texture: "brushed",
  difficultyTarget: "intermediate",
  defectTypes: ["scratch", "dent", "corrosion"],
  defectCount: 3,
  resolution: 384,
  seed: 42,
  datasetId: "vf-benchmark",
};

function ValidationPage() {
  const hydrated = useVisionForge((state) => state.hydrated);
  const tasks = useVisionForge((state) => state.tasks);
  const reviewTask = useVisionForge((state) => state.reviewTask);
  const [cases, setCases] = useState<NegativeCase[] | null>(null);
  const [running, setRunning] = useState(false);
  const [reason, setReason] = useState("");

  const groups = {
    passed: tasks.filter((task) => task.validation.status === "passed"),
    failed: tasks.filter((task) => task.validation.status === "failed"),
    review: tasks.filter((task) => task.validation.status === "requires_human_review"),
  };

  async function runProbe() {
    setRunning(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const task = generateTask(PROBE, "VF-PROBE");
    setCases(runNegativeTests(task, getRaster(task.config)));
    setRunning(false);
  }

  return (
    <>
      <PageHeader
        kicker="Independent checks"
        title="Validation center"
        lede="A task is marked passed only after the image, mask, counts, and reference answers agree. The probe below corrupts copies on purpose."
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Panel>
          <p className="text-xs text-muted uppercase">Passed</p>
          <p className="mt-1 font-mono text-2xl tabular-nums">{groups.passed.length}</p>
        </Panel>
        <Panel>
          <p className="text-xs text-muted uppercase">Failed</p>
          <p className="mt-1 font-mono text-2xl tabular-nums">{groups.failed.length}</p>
        </Panel>
        <Panel>
          <p className="text-xs text-muted uppercase">Human review</p>
          <p className="mt-1 font-mono text-2xl tabular-nums">{groups.review.length}</p>
        </Panel>
      </div>
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium">Negative tests</h2>
            <p className="mt-1 text-sm text-muted">
              Incorrect boxes, counts, areas, a missing mask, a removed overlay, and a missing image.
            </p>
          </div>
          <Button onClick={() => void runProbe()} disabled={running}>
            {running ? "Running…" : "Run negative tests"}
          </Button>
        </div>
        {cases ? (
          <ul className="mt-4 space-y-2 text-sm">
            {cases.map((item) => (
              <li key={item.name} className="flex items-start justify-between gap-3 border-t border-line py-2">
                <span>{item.name}</span>
                <span className={item.detected ? "text-brass" : "text-fg"}>
                  {item.detected ? "Detected" : "Missed"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
      <div className="mt-4 space-y-3">
        {tasks.length === 0 ? (
          <Panel>
            <p className="text-sm text-muted">No generated tasks to review yet.</p>
          </Panel>
        ) : (
          tasks.map((task) => (
            <Panel key={task.taskId}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to="/tasks/$taskId" params={{ taskId: task.taskId }} className="font-mono text-brass">
                  {task.taskId}
                </Link>
                <span className="text-sm text-muted">
                  {task.difficulty} · {task.validation.status.replaceAll("_", " ")}
                  {task.review ? ` · ${task.review.decision}` : ""}
                </span>
              </div>
              {task.validation.errors.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-sm text-muted">
                  {task.validation.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted">
                  Minimum contrast {task.validation.minContrast.toFixed(3)}. {task.questions.length} questions
                  checked against the mask.
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => reviewTask(task.taskId, "accept", reason)}>
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="surface"
                  onClick={() => reviewTask(task.taskId, "reject", reason || "Rejected in review")}
                >
                  Reject
                </Button>
              </div>
            </Panel>
          ))
        )}
        {tasks.length > 0 ? (
          <input
            className="h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg"
            placeholder="Rejection reason applied to the next decision"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        ) : null}
      </div>
    </>
  );
}
