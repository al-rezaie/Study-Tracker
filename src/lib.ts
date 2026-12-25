import type { Store, Session } from "./types";
export const STORAGE_KEY = "study-tracker:data:v1";
export const emptyStore: Store = { days: [], sessions: [], dailyPlan: "" };
export function loadStore(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore;
    const parsed = JSON.parse(raw) as Store;
    if (!Array.isArray(parsed.days) || !Array.isArray(parsed.sessions)) return emptyStore;
    return parsed;
  } catch { return emptyStore; }
}
export function saveStore(store: Store) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); }
  catch { alert("ذخیره‌سازی انجام نشد. ممکن است فضای مرورگر کافی نباشد."); }
}
export function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h) return `${h}h${m ? `${m}min` : ""}`;
  if (m) return `${m}min${s ? `${s}s` : ""}`;
  return `${s}s`;
}
export function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map(n => String(n).padStart(2, "0")).join(":");
}
export function stopwatchValue(s: Session, now: number) {
  return s.stopwatch.elapsedMs + (s.stopwatch.startedAt ? Math.max(0, now - s.stopwatch.startedAt) : 0);
}
export function countdownValue(s: Session, now: number) {
  return s.countdown.status === "running" && s.countdown.endAt
    ? Math.max(0, s.countdown.endAt - now) : s.countdown.remainingMs;
}
export function makeReport(dayId: string, sessions: Session[], startedAt: number) {
  const list = sessions.filter(s => s.studyDayId === dayId);
  const totalMs = list.reduce((sum, s) => sum + s.stopwatch.elapsedMs, 0);
  const totalTests = list.reduce((sum, s) => sum + (s.testCount ?? 0), 0);
  const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long" }).format(new Date(startedAt));
  const lines = [date, "---------------------------------"];
  list.forEach((s, i) => {
    lines.push(s.subject, `مبحث: ${s.topic}`, `تایم مطالعه: ${formatDuration(s.stopwatch.elapsedMs)}`);
    if (s.description.trim()) lines.push(s.description.trim());
    if (s.testCount !== null && s.testCount > 0) lines.push(`تعداد تست: ${s.testCount}`);
    if (i !== list.length - 1) lines.push("---------------------------------");
  });
  lines.push("---------------------------------", `کل تایم مطالعاتی: ${formatDuration(totalMs)}`, `تعداد تست کل: ${totalTests}`);
  return lines.join("\n");
}
