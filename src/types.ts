export type Stopwatch = { elapsedMs: number; startedAt: number | null };
export type Countdown = { durationMs: number; remainingMs: number; endAt: number | null; status: "idle" | "running" | "paused" | "finished" };
export type Session = {
  id: string; studyDayId: string; subject: string; topic: string; description: string;
  testCount: number | null; stopwatch: Stopwatch; countdown: Countdown; createdAt: number; updatedAt: number;
};
export type StudyDay = { id: string; startedAt: number; status: "open" | "completed"; sessionIds: string[] };
export type Store = { days: StudyDay[]; sessions: Session[]; dailyPlan?: string };
