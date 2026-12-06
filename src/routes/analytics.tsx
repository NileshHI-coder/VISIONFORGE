import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { downloadText, evaluationReport } from "@/lib/visionforge/files";
import { NAIVE_BASELINE, summarize } from "@/lib/visionforge/score";
import { useVisionForge } from "@/lib/visionforge/store";
import { DEFECT_LABEL, DIFFICULTIES, MATERIALS, type DefectType } from "@/lib/visionforge/types";

export const Route = createFileRoute("/analytics")({
  component: AnalyticsPage,
});

function AnalyticsPage() {
  const tasks = useVisionForge((state) => state.tasks);
  const runs = useVisionForge((state) => state.runs);
  const [runId, setRunId] = useState<string>("latest");
  const run = runId === "all" ? null : runId === "latest" ? runs[0] : runs.find((item) => item.id === runId);
  const items = runId === "all" ? runs.flatMap((item) => item.items) : (run?.items ?? []);
  const summary = summarize(items);

  return (
    <>
      <PageHeader
        kicker="Findings"
        title="Model strengths and weaknesses"
        lede="Charts use stored responses only. A naive baseline is a scoring floor, not a vision model. Nothing is filled in when no run exists."
        actions={
          <Button
            size="sm"
            variant="surface"
            disabled={!run && items.length === 0}
            onClick={() =>
              downloadText(
                "visionforge-evaluation-report.json",
                JSON.stringify(evaluationReport(run ?? runs[0], tasks), null, 2),
                "application/json",
              )
            }
          >
            Download report
          </Button>
        }
      />
      {tasks.length > 0 ? <Coverage tasks={tasks} /> : null}
      {runs.length === 0 ? (
        <Panel>
          <p className="text-sm leading-6 text-muted">
            No evaluation run is stored. Generate tasks, then score them from the Evaluate page once a Groq key
            is available. Sample size will be reported with the result.
          </p>
        </Panel>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label className="text-sm text-muted">
              Run
              <select
                className="ml-2 h-11 rounded-md border border-line bg-surface px-3 text-fg"
                value={runId}
                onChange={(event) => setRunId(event.target.value)}
              >
                <option value="latest">Latest</option>
                <option value="all">All stored runs</option>
                {runs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.model} · {new Date(item.createdAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm text-muted">
              n = {summary.scored} scored, {summary.unscored} unscored
              {summary.accuracy === null ? "" : ` · ${summary.accuracy}% correct`}
              {run?.model === NAIVE_BASELINE || (runId === "latest" && runs[0]?.model === NAIVE_BASELINE)
                ? " · naive baseline, not a vision model"
                : ""}
            </p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Accuracy by difficulty" data={summary.byDifficulty} />
            <ChartCard title="Accuracy by question type" data={summary.byCategory} />
            <ChartCard title="Accuracy by defect mix" data={summary.byDefect} />
            <ChartCard title="Accuracy by lighting" data={summary.byLighting} />
          </div>
          <Panel className="mt-4">
            <h2 className="text-base font-medium">Failures</h2>
            {summary.failures.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No incorrect scored answers in this selection.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {summary.failures.map((item) => (
                  <li key={`${item.taskId}-${item.questionId}`} className="border-t border-line pt-3 text-sm">
                    <p className="font-mono text-xs text-brass">
                      {item.taskId} · {item.category} · {item.difficulty}
                    </p>
                    <p className="mt-1">{item.prompt}</p>
                    <p className="mt-1 text-muted">
                      Model {formatValue(item.modelAnswer)} · reference {formatValue(item.expected)}
                      {item.iou !== undefined ? ` · IoU ${item.iou}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <p className="mt-4 text-xs leading-5 text-muted">
            Localization passes when bounding-box IoU is at least 0.4. Counts and labels use exact matches.
            Unparsed answers are left unscored instead of being marked wrong. A small n is not a model ranking.
          </p>
        </>
      )}
    </>
  );
}

function Coverage({ tasks }: { tasks: { difficulty: string; config: { material: string }; defects: { type: string }[]; questions: { category: string }[] }[] }) {
  const byDifficulty = DIFFICULTIES.map((level) => ({
    name: level,
    n: tasks.filter((task) => task.difficulty === level).length,
  }));
  const byMaterial = MATERIALS.map((material) => ({
    name: material,
    n: tasks.filter((task) => task.config.material === material).length,
  })).filter((row) => row.n > 0);
  const defectCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();
  for (const task of tasks) {
    for (const type of new Set(task.defects.map((defect) => defect.type))) {
      defectCounts.set(type, (defectCounts.get(type) ?? 0) + 1);
    }
    for (const question of task.questions) {
      categoryCounts.set(question.category, (categoryCounts.get(question.category) ?? 0) + 1);
    }
  }
  return (
    <Panel className="mb-4">
      <h2 className="text-base font-medium">What is in the benchmark</h2>
      <p className="mt-1 text-sm text-muted">{tasks.length} stored tasks. These counts are the dataset, not model accuracy.</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <CountList title="Difficulty" rows={byDifficulty} />
        <CountList title="Material" rows={byMaterial} />
        <CountList
          title="Defects present"
          rows={[...defectCounts.entries()].map(([name, n]) => ({
            name: DEFECT_LABEL[name as DefectType] ?? name,
            n,
          }))}
        />
      </div>
      <p className="mt-3 text-xs text-muted">
        Questions:{" "}
        {[...categoryCounts.entries()]
          .map(([name, n]) => `${name} ${n}`)
          .join(" · ")}
      </p>
    </Panel>
  );
}

function CountList({ title, rows }: { title: string; rows: { name: string; n: number }[] }) {
  return (
    <div>
      <p className="text-xs tracking-wide text-muted uppercase">{title}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.name} className="flex justify-between gap-3">
            <span>{row.name}</span>
            <span className="font-mono tabular-nums">{row.n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChartCard({ title, data }: { title: string; data: { name: string; accuracy: number; n: number }[] }) {
  const rows = data.map((item) => ({ ...item, name: `${item.name} (n=${item.n})` }));
  return (
    <Panel>
      <h2 className="text-base font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No scored answers in this slice.</p>
      ) : (
        <div className="mt-3 h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 40 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} />
              <XAxis dataKey="name" tick={{ fill: "var(--color-muted)", fontSize: 11 }} interval={0} angle={-25} textAnchor="end" />
              <YAxis domain={[0, 100]} tick={{ fill: "var(--color-muted)", fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-line)",
                  color: "var(--color-fg)",
                }}
              />
              <Bar dataKey="accuracy" fill="var(--color-brass)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function formatValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return JSON.stringify(value);
}
