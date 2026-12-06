import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { TaskCanvas } from "@/components/visionforge/task-canvas";
import { downloadText, modelInputPack, researcherDataset, tasksCsv } from "@/lib/visionforge/files";
import { useVisionForge } from "@/lib/visionforge/store";
import { DEFECT_LABEL, type Difficulty, type ValidationStatus } from "@/lib/visionforge/types";

export const Route = createFileRoute("/dataset")({
  component: DatasetPage,
});

function DatasetPage() {
  const hydrated = useVisionForge((state) => state.hydrated);
  const tasks = useVisionForge((state) => state.tasks);
  const clearAll = useVisionForge((state) => state.clearAll);
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");
  const [status, setStatus] = useState<ValidationStatus | "all">("all");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (difficulty !== "all" && task.difficulty !== difficulty) return false;
      if (status !== "all" && task.validation.status !== status) return false;
      if (!needle) return true;
      const hay = [
        task.taskId,
        task.difficulty,
        task.config.material,
        ...task.defects.map((d) => d.type),
        ...task.questions.map((q) => q.prompt),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [tasks, query, difficulty, status]);

  return (
    <>
      <PageHeader
        kicker="Benchmark"
        title="Dataset explorer"
        lede="Every card is regenerated from its seed. Reference answers stay in the ground-truth view, not in the model pack."
        actions={
          <>
            <Button
              size="sm"
              variant="surface"
              disabled={tasks.length === 0}
              onClick={() =>
                downloadText(
                  "visionforge-dataset.json",
                  JSON.stringify(researcherDataset(tasks), null, 2),
                  "application/json",
                )
              }
            >
              JSON with answers
            </Button>
            <Button
              size="sm"
              variant="surface"
              disabled={tasks.length === 0}
              onClick={() =>
                downloadText(
                  "visionforge-model-pack.json",
                  JSON.stringify(modelInputPack(tasks), null, 2),
                  "application/json",
                )
              }
            >
              Model pack
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={tasks.length === 0}
              onClick={() => downloadText("visionforge-tasks.csv", tasksCsv(tasks), "text/csv")}
            >
              CSV
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <input
          className="h-11 rounded-md border border-line bg-surface px-3 text-sm text-fg"
          placeholder="Search id, defect, question"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className="h-11 rounded-md border border-line bg-surface px-3 text-sm text-fg"
          value={difficulty}
          onChange={(event) => setDifficulty(event.target.value as Difficulty | "all")}
        >
          <option value="all">All difficulties</option>
          <option value="basic">Basic</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
        <select
          className="h-11 rounded-md border border-line bg-surface px-3 text-sm text-fg"
          value={status}
          onChange={(event) => setStatus(event.target.value as ValidationStatus | "all")}
        >
          <option value="all">All validation states</option>
          <option value="passed">Passed</option>
          <option value="failed">Failed</option>
          <option value="requires_human_review">Requires human review</option>
        </select>
      </div>
      {!hydrated ? (
        <p className="text-sm text-muted">Loading the local benchmark…</p>
      ) : filtered.length === 0 ? (
        <Panel>
          <p className="text-sm text-muted">
            {tasks.length === 0
              ? "The dataset is empty. Generate a batch before exporting."
              : "No tasks match these filters."}
          </p>
          {tasks.length > 0 ? (
            <Button className="mt-4" variant="ghost" onClick={clearAll}>
              Clear local benchmark
            </Button>
          ) : null}
        </Panel>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            Showing {filtered.length} of {tasks.length}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {filtered.map((task) => (
              <Link
                key={task.taskId}
                to="/tasks/$taskId"
                params={{ taskId: task.taskId }}
                className="rounded-lg border border-line bg-surface p-3"
              >
                <TaskCanvas config={task.config} defects={task.defects} />
                <div className="mt-3 flex items-start justify-between gap-3 text-sm">
                  <div>
                    <p className="font-mono text-brass">{task.taskId}</p>
                    <p className="mt-1 text-muted">
                      {task.defects.map((d) => DEFECT_LABEL[d.type]).join(", ")}
                    </p>
                  </div>
                  <div className="text-right text-muted">
                    <p>{task.difficulty}</p>
                    <p>{task.validation.status.replaceAll("_", " ")}</p>
                  </div>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-fg">{task.questions[0]?.prompt}</p>
              </Link>
            ))}
          </div>
          <Button className="mt-6" variant="ghost" onClick={clearAll}>
            Clear local benchmark
          </Button>
        </>
      )}
    </>
  );
}
