import { randomUUID } from "crypto";

export type TaskStatus =
  | "pending"
  | "processing"
  | "merging"
  | "completed"
  | "failed";

export interface VoiceoverTask {
  taskId: string;
  status: TaskStatus;
  progress: number;
  message: string;
  totalChunks: number | null;
  currentChunk: number | null;
  audioBuffer: Buffer | null;
  error: string | null;
  createdAt: Date;
}

// In-memory task store — keyed by taskId
const tasks = new Map<string, VoiceoverTask>();

// Clean up old tasks after 1 hour
const TASK_TTL_MS = 60 * 60 * 1000;

function cleanup(): void {
  const now = Date.now();
  for (const [id, task] of tasks) {
    if (now - task.createdAt.getTime() > TASK_TTL_MS) {
      tasks.delete(id);
    }
  }
}

setInterval(cleanup, 10 * 60 * 1000);

export function createTask(): VoiceoverTask {
  const task: VoiceoverTask = {
    taskId: randomUUID(),
    status: "pending",
    progress: 0,
    message: "Queued for processing...",
    totalChunks: null,
    currentChunk: null,
    audioBuffer: null,
    error: null,
    createdAt: new Date(),
  };
  tasks.set(task.taskId, task);
  return task;
}

export function getTask(taskId: string): VoiceoverTask | undefined {
  return tasks.get(taskId);
}

export function updateTask(
  taskId: string,
  update: Partial<Omit<VoiceoverTask, "taskId" | "createdAt">>,
): void {
  const task = tasks.get(taskId);
  if (task) {
    Object.assign(task, update);
  }
}
