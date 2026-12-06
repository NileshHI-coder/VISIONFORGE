import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { summarize } from "@/lib/visionforge/score";
import { starterConfigs, STARTER_DATASET } from "@/lib/visionforge/suite";
import { useVisionForge } from "@/lib/visionforge/store";
import { DEFECT_LABEL, DIFFICULTIES } from "@/lib/visionforge/types";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

function Dashboard() {
  const hydrated = useVisionForge((state) => state.hydrated);
  const tasks = useVisionForge((state) => state.tasks);
  const runs = useVisionForge((state) => state.runs);
  const latest = runs[0];
  const summary = latest ? summarize(latest.items) : null;
  const passed = tasks.filter(
    (task) => task.validation.status === "passed" && task.review?.decision !== "reject",
  ).length;
  const rejected = tasks.filter(
    (task) => task.validation.status === "failed" || task.review?.decision === "reject",
  ).length;
  const addTasks = useVisionForge((state) => state.addTasks);
  const [building, setBuilding] = useState(false);
  const starterHere = tasks.some((task) => task.datasetId === STARTER_DATASET);
  const review = tasks.filter(
    (task) => task.validation.status === "requires_human_review" && !task.review,
  ).length;

  async function buildStarter() {
    setBuilding(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const have = new Set(tasks.filter((task) => task.datasetId === STARTER_DATASET).map((task) => task.seed));
    addTasks(starterConfigs().filter((config) => !have.has(config.seed)));
    setBuilding(false);
  }

  return (
    <>
      <PageHeader
        kicker="Visual task factory"
        title="Industrial visual reasoning benchmark"
        lede="VisionForge builds synthetic metal-surface inspections with known defects, asks questions that require looking at the image, and scores a vision model against those hidden answers."
      />
      {!hydrated ? (
        <p className="text-sm text-muted">Loading the local benchmark…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Generated tasks" value={String(tasks.length)} />
            <Stat label="Validated" value={String(passed)} />
            <Stat label="Rejected or failed" value={String(rejected)} />
            <Stat label="Awaiting review" value={String(review)} />
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Stat
              label="Evaluation runs"
              value={String(runs.length)}
              hint={latest ? latest.model : "No model has been scored"}
            />
            <Stat
              label="Latest model accuracy"
              value={summary?.accuracy === null || summary === null ? "—" : `${summary.accuracy}%`}
              hint={
                summary
                  ? `${summary.correct}/${summary.scored} scored answers, ${summary.unscored} unscored`
                  : "Accuracy stays blank until a real Groq run is stored"
              }
            />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Panel>
              <h2 className="text-base font-medium">Why a missed defect matters</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                A scratch, crack, or patch of corrosion that leaves the factory can become a return, a
                leak, or a safety failure. VisionForge does not replace the inspector. It checks whether a
                frontier vision model can count, locate, and tell those defects apart when the answer is
                already known.
              </p>
            </Panel>
            <Panel>
              <h2 className="text-base font-medium">Where the reference answer comes from</h2>
              <ol className="mt-3 space-y-2 text-sm leading-6 text-muted">
                <li>1. Defects are painted with a fixed seed, into a separate mask.</li>
                <li>2. Counts, areas, and boxes are measured from that mask, not from a model.</li>
                <li>3. Questions are kept only when that measurement has one answer.</li>
              </ol>
            </Panel>
          </div>

          <Panel className="mt-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-medium">Recent tasks</h2>
              <Link to="/generate" className="text-sm text-brass">
                Generate
              </Link>
            </div>
            {tasks.length === 0 ? (
              <div className="mt-3">
                <p className="text-sm text-muted">
                  Nothing has been generated in this browser yet. The starter set is 12 real plates:
                  four metals, three difficulties, and every defect type, including scratch versus crack.
                </p>
                <Button className="mt-3" onClick={() => void buildStarter()} disabled={building}>
                  {building ? "Building plates…" : "Add starter benchmark"}
                </Button>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {tasks.slice(-5).reverse().map((task) => (
                  <li key={task.taskId} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <Link to="/tasks/$taskId" params={{ taskId: task.taskId }} className="font-mono text-brass">
                      {task.taskId}
                    </Link>
                    <span className="text-muted">
                      {task.defects.map((d) => DEFECT_LABEL[d.type]).join(", ")}
                    </span>
                    <span className="hidden text-muted sm:inline">{task.difficulty}</span>
                    <span className="text-muted">{task.validation.status.replaceAll("_", " ")}</span>
                  </li>
                ))}
              </ul>
            )}
            {tasks.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted">
                {DIFFICULTIES.map((level) => (
                  <span key={level}>
                    {level} {tasks.filter((task) => task.difficulty === level).length}
                  </span>
                ))}
                {starterHere ? null : (
                  <Button size="sm" variant="surface" onClick={() => void buildStarter()} disabled={building}>
                    {building ? "Building plates…" : "Add starter benchmark"}
                  </Button>
                )}
              </div>
            ) : null}
          </Panel>
        </>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Panel>
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-2 font-mono text-3xl tabular-nums text-fg">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </Panel>
  );
}
