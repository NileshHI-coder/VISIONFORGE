import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/visionforge/shell";
import { jpegDataUrl } from "@/lib/visionforge/canvas";
import { getGroqStatus, runGroqEvaluation } from "@/lib/visionforge/groq.functions";
import { naiveAnswer, scoreAnswer, NAIVE_BASELINE, type RunItem } from "@/lib/visionforge/score";
import { useVisionForge, type EvalRun } from "@/lib/visionforge/store";

export const Route = createFileRoute("/evaluate")({
  component: EvaluatePage,
});

function EvaluatePage() {
  const hydrated = useVisionForge((state) => state.hydrated);
  const tasks = useVisionForge((state) => state.tasks);
  const runs = useVisionForge((state) => state.runs);
  const addRun = useVisionForge((state) => state.addRun);
  const [status, setStatus] = useState<{ configured: boolean; model: string } | null>(null);
  const [model, setModel] = useState("qwen/qwen3.8-27b");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string>("");
  const [error, setError] = useState<string>("");

  useEffect(() => {
    void getGroqStatus().then((next) => {
      setStatus(next);
      setModel(next.model);
    });
  }, []);

  const eligible = tasks.filter((task) => task.validation.status !== "failed" && task.questions.length > 0);

  function toggle(taskId: string) {
    setSelected((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  }

  async function run() {
    const chosen = eligible.filter((task) => selected.includes(task.taskId)).slice(0, 8);
    if (chosen.length === 0) return;
    setBusy(true);
    setError("");
    const items: RunItem[] = [];
    let latencyMs = 0;
    let runError: string | undefined;
    for (let index = 0; index < chosen.length; index++) {
      const task = chosen[index]!;
      setProgress(`Sending ${task.taskId} (${index + 1}/${chosen.length})`);
      let result;
      try {
        result = await runGroqEvaluation({
          data: {
            taskId: task.taskId,
            imageDataUrl: jpegDataUrl(task.config),
            model,
            questions: task.questions.map((question) => ({
              id: question.id,
              prompt: question.prompt,
              answerType: question.answerType,
            })),
          },
        });
      } catch (caught) {
        runError = caught instanceof Error ? caught.message : "Evaluation failed.";
        break;
      }
      if (!result.ok) {
        runError = result.message;
        break;
      }
      latencyMs += result.latencyMs;
      for (const question of task.questions) {
        const found = result.answers.find((answer) => answer.questionId === question.id);
        const scored = found
          ? scoreAnswer(question, found.answer)
          : { correct: null as boolean | null, method: result.parseError ? "malformed_response" : "missing" };
        items.push({
          taskId: task.taskId,
          questionId: question.id,
          category: question.category,
          difficulty: task.difficulty,
          defectTypes: task.defects.map((defect) => defect.type),
          material: task.config.material,
          lighting: task.config.lighting,
          correct: scored.correct,
          method: scored.method,
          iou: scored.iou,
          expected: question.expected,
          modelAnswer: found?.answer ?? null,
          explanation: found?.explanation ?? result.parseError ?? "",
          prompt: question.prompt,
        });
      }
    }
    const run: EvalRun = {
      id: `run-${Date.now()}`,
      createdAt: Date.now(),
      model,
      latencyMs,
      error: runError,
      items,
    };
    if (items.length > 0 || runError) addRun(run);
    if (runError) setError(runError);
    setProgress("");
    setBusy(false);
  }

  function runBaseline() {
    const chosen = (
      selected.length > 0 ? eligible.filter((task) => selected.includes(task.taskId)) : eligible
    ).slice(0, 24);
    if (chosen.length === 0) return;
    const items: RunItem[] = [];
    for (const task of chosen) {
      for (const question of task.questions) {
        const modelAnswer = naiveAnswer(question);
        const scored = scoreAnswer(question, modelAnswer);
        items.push({
          taskId: task.taskId,
          questionId: question.id,
          category: question.category,
          difficulty: task.difficulty,
          defectTypes: task.defects.map((defect) => defect.type),
          material: task.config.material,
          lighting: task.config.lighting,
          correct: scored.correct,
          method: scored.method,
          iou: scored.iou,
          expected: question.expected,
          modelAnswer,
          explanation: "Fixed guess. The image was not used.",
          prompt: question.prompt,
        });
      }
    }
    addRun({
      id: `run-${Date.now()}`,
      createdAt: Date.now(),
      model: NAIVE_BASELINE,
      latencyMs: 0,
      items,
    });
    setError("");
  }

  const latest = runs[0];

  return (
    <>
      <PageHeader
        kicker="Groq"
        title="Model evaluation"
        lede="The model receives the plate and the questions. Counts, boxes, masks, and reference answers stay on this side of the scoring step."
      />
      <Panel>
        <p className="text-sm text-muted">
          {status === null
            ? "Checking whether a Groq key is configured…"
            : status.configured
              ? `Server key is configured. Default model ${status.model}.`
              : "No Groq key is configured on the server. Generate and validate still work. The naive baseline below is a scoring floor, not a vision model."}
        </p>
        <label className="mt-4 block text-sm">
          <span className="text-muted">Model id</span>
          <input
            className="mt-1 h-11 w-full rounded-md border border-line bg-bg px-3 font-mono text-sm text-fg"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          />
        </label>
        <p className="mt-2 text-xs text-muted">Initial vision model: qwen/qwen3.8-27b. Image and text inputs.</p>
      </Panel>
      <Panel className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-medium">Tasks</h2>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="surface"
              onClick={() => setSelected(eligible.slice(0, 4).map((task) => task.taskId))}
            >
              Select up to 4 validated
            </Button>
            <Button onClick={() => void run()} disabled={busy || selected.length === 0 || !status?.configured}>
              {busy ? progress || "Evaluating…" : "Start Groq evaluation"}
            </Button>
            <Button variant="surface" onClick={runBaseline} disabled={busy || eligible.length === 0}>
              Score naive baseline
            </Button>
          </div>
        </div>
        {eligible.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No validated tasks with questions are available.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {eligible.map((task) => (
              <li key={task.taskId} className="flex items-center gap-3 py-2 text-sm">
                <input
                  className="size-4"
                  type="checkbox"
                  checked={selected.includes(task.taskId)}
                  onChange={() => toggle(task.taskId)}
                />
                <span className="font-mono">{task.taskId}</span>
                <span className="text-muted">{task.difficulty}</span>
                <span className="text-muted">{task.questions.length} questions</span>
              </li>
            ))}
          </ul>
        )}
        {error ? <p className="mt-3 text-sm text-fg">{error}</p> : null}
        <p className="mt-3 text-xs leading-5 text-muted">
          The naive baseline always answers zero, no, pass, or an empty list. It never receives the image.
          Use it to check that the questions are not free points. It is not a model result.
        </p>
        {progress ? <p className="mt-3 text-sm text-muted">{progress}</p> : null}
      </Panel>
      {latest ? (
        <Panel className="mt-4 overflow-x-auto">
          <h2 className="text-base font-medium">Latest response</h2>
          <p className="mt-1 text-sm text-muted">
            {latest.model} · {latest.items.length} answers · {latest.latencyMs} ms
            {latest.error ? ` · ${latest.error}` : ""}
          </p>
          <table className="mt-3 w-full min-w-[40rem] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 font-medium">Task</th>
                <th className="py-2 font-medium">Question</th>
                <th className="py-2 font-medium">Model</th>
                <th className="py-2 font-medium">Reference</th>
                <th className="py-2 font-medium">Score</th>
              </tr>
            </thead>
            <tbody>
              {latest.items.map((item) => (
                <tr key={`${item.taskId}-${item.questionId}`} className="border-t border-line align-top">
                  <td className="py-2 font-mono">{item.taskId}</td>
                  <td className="py-2">{item.prompt}</td>
                  <td className="py-2 font-mono">{formatValue(item.modelAnswer)}</td>
                  <td className="py-2 font-mono">{formatValue(item.expected)}</td>
                  <td className="py-2">
                    {item.correct === null ? "Unscored" : item.correct ? "Correct" : "Wrong"}
                    <span className="block text-xs text-muted">{item.method}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}
    </>
  );
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
