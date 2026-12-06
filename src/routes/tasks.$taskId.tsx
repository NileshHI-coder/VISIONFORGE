import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { TaskCanvas } from "@/components/visionforge/task-canvas";
import { downloadCanvasPng, downloadMaskPng } from "@/lib/visionforge/canvas";
import { getRaster } from "@/lib/visionforge/generate";
import { downloadText } from "@/lib/visionforge/files";
import { maskChecksum } from "@/lib/visionforge/raster";
import { useVisionForge } from "@/lib/visionforge/store";
import { DEFECT_LABEL, MATERIAL_LABEL } from "@/lib/visionforge/types";

export const Route = createFileRoute("/tasks/$taskId")({
  component: TaskPage,
});

function TaskPage() {
  const { taskId } = Route.useParams();
  const hydrated = useVisionForge((state) => state.hydrated);
  const task = useVisionForge((state) => state.tasks.find((item) => item.taskId === taskId));
  const reviewTask = useVisionForge((state) => state.reviewTask);
  const removeTask = useVisionForge((state) => state.removeTask);
  const canvasHost = useRef<HTMLDivElement>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showMask, setShowMask] = useState(false);
  const [reason, setReason] = useState("");

  if (!hydrated) {
    return <p className="text-sm text-muted">Loading the local benchmark…</p>;
  }

  if (!task) {
    return (
      <Panel>
        <p className="text-sm text-muted">This task is not in the local benchmark.</p>
        <Link to="/dataset" className="mt-3 inline-block text-sm text-brass">
          Back to dataset
        </Link>
      </Panel>
    );
  }

  const fresh = maskChecksum(getRaster(task.config).mask);
  const aligned = fresh === task.maskChecksum;

  return (
    <>
      <PageHeader
        kicker="Ground truth"
        title={task.taskId}
        lede="Boxes and answers on this page are for inspection. They are not included in the payload sent to Groq."
        actions={
          <>
            <Button
              size="sm"
              variant="surface"
              onClick={() => {
                const canvas = canvasHost.current?.querySelector("canvas");
                if (canvas) downloadCanvasPng(`${task.taskId}.png`, canvas);
              }}
            >
              Download image
            </Button>
            <Button
              size="sm"
              variant="surface"
              onClick={() => downloadMaskPng(`${task.taskId}-mask.png`, task.config, task.defects)}
            >
              Download mask
            </Button>
            <Button
              size="sm"
              variant="surface"
              onClick={() =>
                downloadText(
                  `${task.taskId}.json`,
                  JSON.stringify(
                    {
                      task_id: task.taskId,
                      seed: task.seed,
                      image_dimensions: { width: task.width, height: task.height },
                      defects: task.defects,
                      ground_truth: task.groundTruth,
                      questions: task.questions,
                      validation: task.validation,
                    },
                    null,
                    2,
                  ),
                  "application/json",
                )
              }
            >
              Download JSON
            </Button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel>
          <div className="mb-3 flex flex-wrap gap-2">
            <Button size="sm" variant={showBoxes ? "primary" : "surface"} onClick={() => setShowBoxes((v) => !v)}>
              Bounding boxes
            </Button>
            <Button size="sm" variant={showMask ? "primary" : "surface"} onClick={() => setShowMask((v) => !v)}>
              Segmentation mask
            </Button>
          </div>
          <div ref={canvasHost}>
            <TaskCanvas config={task.config} defects={task.defects} showBoxes={showBoxes} showMask={showMask} />
          </div>
          <p className="mt-3 text-sm text-muted">
            {aligned
              ? "Redrawn mask matches the stored checksum."
              : "Stored checksum does not match a fresh render. Do not trust this task until it is regenerated."}
          </p>
        </Panel>
        <div className="space-y-4">
          <Panel>
            <dl className="space-y-2 text-sm">
              <Row label="Material" value={MATERIAL_LABEL[task.config.material]} />
              <Row label="Lighting" value={task.config.lighting} />
              <Row label="Texture" value={task.config.texture} />
              <Row label="Difficulty" value={task.difficulty} />
              <Row label="Seed" value={String(task.seed)} />
              <Row label="Validation" value={task.validation.status.replaceAll("_", " ")} />
              <Row label="Inspection" value={task.groundTruth.pass_fail} />
            </dl>
            <p className="mt-3 text-xs leading-5 text-muted">{task.groundTruth.policy}</p>
          </Panel>
          <Panel>
            <h2 className="text-sm font-medium">Human review</h2>
            <textarea
              className="mt-2 h-20 w-full rounded-md border border-line bg-bg p-2 text-sm text-fg"
              placeholder="Reason, if you reject it"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => reviewTask(task.taskId, "accept", reason)}>
                Accept
              </Button>
              <Button size="sm" variant="surface" onClick={() => reviewTask(task.taskId, "reject", reason || "Rejected")}>
                Reject
              </Button>
            </div>
            {task.review ? (
              <p className="mt-2 text-sm text-muted">
                {task.review.decision}: {task.review.reason || "no reason recorded"}
              </p>
            ) : null}
            <Button className="mt-3" size="sm" variant="ghost" onClick={() => removeTask(task.taskId)}>
              Remove task
            </Button>
          </Panel>
        </div>
      </div>
      <Panel className="mt-4 overflow-x-auto">
        <h2 className="text-base font-medium">Measured defects</h2>
        <table className="mt-3 w-full min-w-[36rem] text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="py-2 font-medium">Id</th>
              <th className="py-2 font-medium">Type</th>
              <th className="py-2 font-medium">Box</th>
              <th className="py-2 font-medium">Area</th>
              <th className="py-2 font-medium">Severity</th>
              <th className="py-2 font-medium">Quadrant</th>
              <th className="py-2 font-medium">Contrast</th>
            </tr>
          </thead>
          <tbody>
            {task.defects.map((defect) => (
              <tr key={defect.id} className="border-t border-line font-mono tabular-nums">
                <td className="py-2">{defect.id}</td>
                <td>{DEFECT_LABEL[defect.type]}</td>
                <td>{defect.bbox.join(", ")}</td>
                <td>{defect.area}</td>
                <td>{defect.severity}</td>
                <td>{defect.quadrant ?? "—"}</td>
                <td>{defect.contrast.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel className="mt-4">
        <h2 className="text-base font-medium">Questions and reference answers</h2>
        <ul className="mt-3 space-y-4">
          {task.questions.map((question) => (
            <li key={question.id}>
              <p className="text-xs tracking-wide text-muted uppercase">{question.category}</p>
              <p className="mt-1 text-sm">{question.prompt}</p>
              <p className="mt-1 font-mono text-sm text-brass">{formatAnswer(question.expected)}</p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="mt-4">
        <h2 className="text-base font-medium">Validation checks</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {task.validation.checks.map((check) => (
            <li key={check.name} className="flex gap-3">
              <span className={check.pass ? "text-brass" : "text-fg"}>{check.pass ? "Pass" : "Fail"}</span>
              <span>
                <span className="text-fg">{check.name}. </span>
                <span className="text-muted">{check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-mono">{value}</dd>
    </div>
  );
}

function formatAnswer(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
