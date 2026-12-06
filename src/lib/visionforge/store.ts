import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { generateTask } from "./generate.ts";
import type { RunItem } from "./score.ts";
import type { ReviewDecision, ScenarioConfig, TaskRecord } from "./types.ts";

export interface EvalRun {
  id: string;
  createdAt: number;
  model: string;
  latencyMs: number;
  error?: string;
  items: RunItem[];
}

interface VisionState {
  hydrated: boolean;
  tasks: TaskRecord[];
  runs: EvalRun[];
  nextSerial: number;
  setHydrated: (value: boolean) => void;
  addTasks: (configs: ScenarioConfig[]) => TaskRecord[];
  reviewTask: (taskId: string, decision: ReviewDecision["decision"], reason: string) => void;
  removeTask: (taskId: string) => void;
  clearAll: () => void;
  addRun: (run: EvalRun) => void;
}

export const useVisionForge = create<VisionState>()(
  persist(
    (set) => ({
      hydrated: false,
      tasks: [],
      runs: [],
      nextSerial: 1,
      setHydrated: (value) => set({ hydrated: value }),
      addTasks: (configs) => {
        const created: TaskRecord[] = [];
        set((state) => {
          let serial = state.nextSerial;
          for (const config of configs) {
            const taskId = `VF-${String(serial).padStart(4, "0")}`;
            serial += 1;
            const task = generateTask(config, taskId);
            task.createdAt = Date.now();
            task.imageFile = `${taskId}.png`;
            created.push(task);
          }
          return { tasks: [...state.tasks, ...created], nextSerial: serial };
        });
        return created;
      },
      reviewTask: (taskId, decision, reason) =>
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.taskId === taskId
              ? { ...task, review: { decision, reason, at: Date.now() } }
              : task,
          ),
        })),
      removeTask: (taskId) =>
        set((state) => ({ tasks: state.tasks.filter((task) => task.taskId !== taskId) })),
      clearAll: () => set({ tasks: [], runs: [], nextSerial: 1 }),
      addRun: (run) => set((state) => ({ runs: [run, ...state.runs].slice(0, 30) })),
    }),
    {
      name: "visionforge-v1",
      skipHydration: true,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        tasks: state.tasks,
        runs: state.runs,
        nextSerial: state.nextSerial,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
    },
  ),
);
