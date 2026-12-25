import { useEffect, useRef, useState } from "react";
import { BookOpen, Clock3, FileText, Plus, Play, Pause, Square, ArrowRight, Check, Copy, Pencil, X, Minus, Trash2, RotateCcw } from "lucide-react";
import type { Store, Session, StudyDay } from "./types";
import { emptyStore, loadStore, saveStore, formatClock, formatDuration, stopwatchValue, countdownValue, makeReport } from "./lib";

type Page = "dashboard" | "sessions" | "dailyPlan" | "report";
const uid = () => crypto.randomUUID();
const blankSession = (dayId: string): Session => ({
  id: uid(), studyDayId: dayId, subject: "", topic: "", description: "", testCount: null,
  stopwatch: { elapsedMs: 0, startedAt: null },
  countdown: { durationMs: 25 * 60_000, remainingMs: 25 * 60_000, endAt: null, status: "idle" },
  createdAt: Date.now(), updatedAt: Date.now()
});

export default function App() {
  const [store, setStore] = useState<Store>(loadStore);
  const [page, setPage] = useState<Page>("dashboard");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Session | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [durationInput, setDurationInput] = useState("25:00");
  const [copied, setCopied] = useState(false);
  const [dailyPlanDraft, setDailyPlanDraft] = useState(store.dailyPlan ?? "");
  const [dailyPlanEditing, setDailyPlanEditing] = useState(!store.dailyPlan);
  const audioContextRef = useRef<AudioContext | null>(null);
  const alarmNodesRef = useRef<OscillatorNode[]>([]);
  const alertedSessionIdsRef = useRef<Set<string>>(new Set());

  function stopAlarm() {
    alarmNodesRef.current.forEach(node => { try { node.stop(); } catch { /* already stopped */ } });
    alarmNodesRef.current = [];
  }
  function unlockAudio() {
    try {
      if (!audioContextRef.current) audioContextRef.current = new window.AudioContext();
      if (audioContextRef.current.state === "suspended") void audioContextRef.current.resume();
    } catch { /* audio is optional when unsupported */ }
  }
  function playAlarm() {
    try {
      if (!audioContextRef.current) audioContextRef.current = new window.AudioContext();
      const context = audioContextRef.current;
      if (context.state === "suspended") void context.resume();
      const start = context.currentTime + 0.05;
      for (let i = 0; i < 4; i++) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const at = start + i * 0.48;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.22, at + 0.025);
        gain.gain.setValueAtTime(0.22, at + 0.22);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
        oscillator.connect(gain); gain.connect(context.destination);
        oscillator.start(at); oscillator.stop(at + 0.36);
        alarmNodesRef.current.push(oscillator);
      }
    } catch { /* audio is optional when unsupported or blocked */ }
  }

  useEffect(() => { saveStore(store); }, [store]);
  useEffect(() => { setDailyPlanDraft(store.dailyPlan ?? ""); }, [store.dailyPlan]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);

  const openDay = store.days.find(d => d.status === "open") ?? null;
  const currentSessions = openDay ? store.sessions.filter(s => s.studyDayId === openDay.id) : [];
  const activeSession = store.sessions.find(s => s.id === activeId) ?? null;
  const allCurrentMs = currentSessions.reduce((n, s) => n + stopwatchValue(s, now), 0);
  const allTests = currentSessions.reduce((n, s) => n + (s.testCount ?? 0), 0);

  function updateSession(id: string, updater: (s: Session) => Session) {
    setStore(prev => ({ ...prev, sessions: prev.sessions.map(s => s.id === id ? updater(s) : s) }));
  }
  function stopSessionTimers(id: string) {
    updateSession(id, s => {
      const elapsed = stopwatchValue(s, Date.now());
      const remaining = countdownValue(s, Date.now());
      return { ...s, stopwatch: { elapsedMs: elapsed, startedAt: null },
        countdown: { ...s.countdown, remainingMs: remaining, endAt: null, status: s.countdown.status === "finished" ? "finished" : "paused" } };
    });
  }
  function leaveSession() {
    if (activeId) stopSessionTimers(activeId);
    setActiveId(null);
  }
  function createSession() {
    let day = openDay;
    if (!day) {
      day = { id: uid(), startedAt: Date.now(), status: "open", sessionIds: [] };
      setStore(prev => ({ ...prev, days: [...prev.days, day!] }));
    }
    setEditing(blankSession(day.id)); setShowForm(true);
  }
  function saveSession() {
    if (!editing || !editing.subject.trim() || !editing.topic.trim()) return;
    const exists = store.sessions.some(s => s.id === editing.id);
    setStore(prev => ({ ...prev, sessions: exists
      ? prev.sessions.map(s => s.id === editing.id ? { ...editing, updatedAt: Date.now() } : s)
      : [...prev.sessions, editing] }));
    setShowForm(false); setEditing(null);
  }
  function startStopwatch(s: Session) {
    updateSession(s.id, x => ({ ...x, stopwatch: x.stopwatch.startedAt
      ? { elapsedMs: stopwatchValue(x, Date.now()), startedAt: null }
      : { ...x.stopwatch, startedAt: Date.now() } }));
  }
  function resetStopwatch(s: Session) {
    updateSession(s.id, x => ({ ...x, stopwatch: { elapsedMs: 0, startedAt: null } }));
  }
  function startCountdown(s: Session) {
    unlockAudio();
    updateSession(s.id, x => {
      if (x.countdown.status === "running") return { ...x, countdown: { ...x.countdown, remainingMs: countdownValue(x, Date.now()), endAt: null, status: "paused" } };
      const remaining = countdownValue(x, Date.now());
      if (remaining <= 0) return { ...x, countdown: { ...x.countdown, remainingMs: 0, endAt: null, status: "finished" } };
      return { ...x, countdown: { ...x.countdown, remainingMs: remaining, endAt: Date.now() + remaining, status: "running" } };
    });
  }
  function resetCountdown(s: Session) {
    stopAlarm();
    alertedSessionIdsRef.current.delete(s.id);
    const ms = s.countdown.durationMs;
    updateSession(s.id, x => ({ ...x, countdown: { durationMs: ms, remainingMs: ms, endAt: null, status: "idle" } }));
  }
  useEffect(() => {
    store.sessions.forEach(s => {
      if (s.countdown.status === "running" && s.countdown.endAt && now >= s.countdown.endAt) {
        if (!alertedSessionIdsRef.current.has(s.id)) {
          alertedSessionIdsRef.current.add(s.id);
          playAlarm();
        }
        updateSession(s.id, x => ({ ...x, countdown: { ...x.countdown, remainingMs: 0, endAt: null, status: "finished" } }));
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  function saveDailyPlan() {
    const plan = dailyPlanDraft.trim();
    if (!plan) { alert("اول برنامه روزانه‌ات را وارد کن."); return; }
    if (openDay) {
      setStore(prev => ({ ...prev, dailyPlan: plan }));
    } else {
      const day: StudyDay = { id: uid(), startedAt: Date.now(), status: "open", sessionIds: [] };
      setStore(prev => ({ ...prev, days: [...prev.days, day], dailyPlan: plan }));
    }
    setDailyPlanEditing(false);
  }
  function finishDay() {
    if (!openDay) return;
    if (!confirm("با اتمام روز مطالعاتی، گزارش، برنامه روزانه، تمام جلسات و زمان‌های ثبت‌شده برای همیشه پاک می‌شوند. قبل از ادامه، اگر به گزارش نیاز داری آن را کپی کن. ادامه می‌دهی؟")) return;
    setStore(emptyStore);
    setActiveId(null);
    setDailyPlanDraft("");
    setDailyPlanEditing(true);
    setCopied(false);
    setPage("dashboard");
  }
  const report = openDay ? makeReport(openDay.id, currentSessions.map(s => ({
    ...s,
    stopwatch: { elapsedMs: stopwatchValue(s, now), startedAt: null },
    countdown: { ...s.countdown, remainingMs: countdownValue(s, now), endAt: null, status: s.countdown.status === "finished" ? "finished" as const : "paused" as const }
  })), openDay.startedAt) : "هنوز گزارشی وجود ندارد.";
  async function copyReport() {
    try { await navigator.clipboard.writeText(report); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { alert("کپی خودکار ممکن نیست؛ متن گزارش را انتخاب و کپی کن."); }
  }

  const nav = [{ id: "dashboard" as Page, label: "داشبورد", icon: BookOpen }, { id: "sessions" as Page, label: "جلسات", icon: Clock3 }, { id: "dailyPlan" as Page, label: "برنامه روزانه", icon: FileText }, { id: "report" as Page, label: "گزارش", icon: FileText }];
  return <div className="app-shell" dir="rtl">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">م</div><span>مطالعه</span></div>
      <nav>{nav.map(n => <button key={n.id} className={`nav-item ${page === n.id ? "selected" : ""}`} onClick={() => { leaveSession(); setPage(n.id); }}><n.icon size={18}/><span>{n.label}</span></button>)}</nav>
      <div className="sidebar-foot">ذخیره‌سازی روی همین دستگاه</div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="eyebrow">ردیاب مطالعه شخصی</div><h1>{activeSession ? activeSession.subject : nav.find(n => n.id === page)?.label}</h1></div>
        <button className="primary" onClick={createSession}><Plus size={17}/> جلسه جدید</button>
      </header>

      {activeSession ? <section className="content">
        <button className="back-link" onClick={leaveSession}><ArrowRight size={16}/> بازگشت به جلسات</button>
        <div className="session-heading"><div><h2>{activeSession.subject}</h2><p>{activeSession.topic}</p></div><button className="ghost" onClick={() => { setEditing(activeSession); setShowForm(true); }}><Pencil size={16}/> ویرایش</button></div>
        {activeSession.description && <p className="description">{activeSession.description}</p>}
        <div className="timer-grid">
          <div className="panel timer-panel"><div className="panel-title">زمان مطالعه</div><div className="timer-value">{formatClock(stopwatchValue(activeSession, now))}</div><div className="timer-actions">
            <button className="primary" onClick={() => startStopwatch(activeSession)}>{activeSession.stopwatch.startedAt ? <><Pause size={16}/> توقف</> : <><Play size={16}/> شروع</>}</button>
            <button className="ghost" onClick={() => resetStopwatch(activeSession)}><RotateCcw size={15}/> ریست</button>
            <span className="muted">فقط این زمان در گزارش محاسبه می‌شود</span></div></div>
          <div className="panel timer-panel"><div className="panel-title">تایمر تست‌زنی</div><div className="timer-value">{formatClock(countdownValue(activeSession, now))}</div><div className="timer-actions">
            <button className="primary" onClick={() => startCountdown(activeSession)}>{activeSession.countdown.status === "running" ? <><Pause size={16}/> توقف</> : <><Play size={16}/> شروع</>}</button>
            <button className="ghost" onClick={() => resetCountdown(activeSession)}><Square size={15}/> بازنشانی</button></div>
            <div className="duration-row"><label>مدت (دقیقه:ثانیه یا ساعت:دقیقه:ثانیه)</label><input className="duration-input" type="text" inputMode="numeric" dir="ltr" placeholder="20:30 یا 1:20:17" value={durationInput} onChange={e => setDurationInput(e.target.value)} /><button className="text-button" onClick={() => { const rawTime = durationInput.trim(); const parts = rawTime.split(":").map(v => Number(v)); const valid = /^\d{1,3}:\d{2}$/.test(rawTime) || /^\d{1,3}:\d{2}:\d{2}$/.test(rawTime); const validParts = valid && parts.every(v => Number.isInteger(v) && v >= 0) && parts.slice(1).every(v => v < 60) && parts.some(v => v > 0); if (!validParts) { alert("زمان را به شکل 20:30 یا 1:20:17 وارد کن."); return; } const seconds = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2]; const ms = seconds * 1000; stopAlarm(); alertedSessionIdsRef.current.delete(activeSession.id); updateSession(activeSession.id, x => ({ ...x, countdown: { durationMs: ms, remainingMs: ms, endAt: null, status: "idle" } })); }}>اعمال</button></div>
          </div>
        </div>
        <div className="panel detail-row test-counter">
          <div className="test-count-control"><span className="muted">تعداد تست</span><div className="stepper"><button className="icon-button" aria-label="زیاد کردن تعداد تست" onClick={() => updateSession(activeSession.id, x => ({ ...x, testCount: (x.testCount ?? 0) + 1 }))}><Plus size={17}/></button><input aria-label="تعداد تست" type="number" min="0" step="1" value={activeSession.testCount ?? 0} onChange={e => updateSession(activeSession.id, x => ({ ...x, testCount: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}/><button className="icon-button" aria-label="کم کردن تعداد تست" onClick={() => updateSession(activeSession.id, x => ({ ...x, testCount: Math.max(0, (x.testCount ?? 0) - 1) }))}><Minus size={17}/></button></div></div>
        </div>
      </section> : <>
        {page === "dashboard" && <section className="content">
          <div className="summary-grid"><div className="panel summary"><span className="muted">مجموع زمان مطالعه روز جاری</span><strong>{formatDuration(allCurrentMs)}</strong></div><div className="panel summary"><span className="muted">تعداد جلسات</span><strong>{currentSessions.length}</strong></div><div className="panel summary"><span className="muted">تعداد تست‌ها</span><strong>{allTests}</strong></div></div>
          <div className="section-heading"><h2>جلسات امروز</h2><button className="text-button" onClick={() => setPage("sessions")}>مشاهده همه</button></div>
          <SessionList sessions={currentSessions} onOpen={setActiveId} onEdit={s => { setEditing(s); setShowForm(true); }} onDelete={id => { if(confirm("این جلسه حذف شود؟")) setStore(p => ({...p, sessions:p.sessions.filter(s=>s.id!==id)})); }} now={now}/>
        </section>}
        {page === "sessions" && <section className="content"><div className="section-heading"><h2>جلسات روز جاری</h2><span className="muted">{currentSessions.length} جلسه</span></div><SessionList sessions={currentSessions} onOpen={setActiveId} onEdit={s => { setEditing(s); setShowForm(true); }} onDelete={id => { if(confirm("این جلسه حذف شود؟")) setStore(p => ({...p, sessions:p.sessions.filter(s=>s.id!==id)})); }} now={now}/></section>}
        {page === "dailyPlan" && <section className="content">
          <div className="panel daily-plan-panel">
            <div className="section-heading"><h2>برنامه امروز</h2>{!dailyPlanEditing && <span className="muted">تا پایان روز مطالعاتی ذخیره می‌شود</span>}</div>
            {dailyPlanEditing ? <>
              <textarea className="daily-plan-input" value={dailyPlanDraft} onChange={e => setDailyPlanDraft(e.target.value)} placeholder="برنامه امروزت را اینجا Paste کن..." dir="auto" />
              <div className="daily-plan-actions">
                {store.dailyPlan && <button className="ghost" onClick={() => { setDailyPlanDraft(store.dailyPlan ?? ""); setDailyPlanEditing(false); }}>انصراف</button>}
                <button className="primary" onClick={saveDailyPlan}><Check size={16}/> اوکی، ذخیره برنامه</button>
              </div>
            </> : <>
              <pre className="daily-plan-text" dir="auto">{store.dailyPlan}</pre>
              <div className="daily-plan-actions"><button className="ghost" onClick={() => setDailyPlanEditing(true)}><Pencil size={16}/> ویرایش برنامه</button></div>
            </>}
          </div>
        </section>}
        {page === "report" && <section className="content"><div className="panel report-panel"><div className="section-heading"><h2>گزارش روز مطالعاتی</h2><button className="primary" onClick={copyReport} disabled={!openDay}><Copy size={16}/>{copied ? "کپی شد" : "کپی گزارش"}</button></div><pre className="report-text">{report}</pre></div>
          {openDay && <button className="finish-button finish-danger" onClick={finishDay}><Check size={16}/> اتمام روز مطالعاتی و پاک‌سازی اطلاعات</button>}
        </section>}
      </>}
    </main>
    {showForm && editing && <div className="modal-backdrop" onMouseDown={e => { if(e.target === e.currentTarget) {setShowForm(false);setEditing(null);} }}><form className="modal" onSubmit={e => {e.preventDefault();saveSession();}}>
      <div className="modal-head"><h2>{store.sessions.some(s=>s.id===editing.id) ? "ویرایش جلسه" : "جلسه جدید"}</h2><button type="button" className="icon-button" onClick={() => {setShowForm(false);setEditing(null);}}><X size={18}/></button></div>
      <label>درس <input required value={editing.subject} onChange={e=>setEditing({...editing,subject:e.target.value})} placeholder="مثلاً فیزیک"/></label>
      <label>مبحث <input required value={editing.topic} onChange={e=>setEditing({...editing,topic:e.target.value})} placeholder="مثلاً فصل اول"/></label>
      <label>توضیحات <textarea value={editing.description} onChange={e=>setEditing({...editing,description:e.target.value})} placeholder="اختیاری"/></label>
      <label>تعداد تست <input type="number" min="0" step="1" value={editing.testCount ?? ""} onChange={e=>setEditing({...editing,testCount:e.target.value===""?null:Math.max(0,Math.floor(Number(e.target.value)))})} placeholder="اختیاری"/></label>
      <div className="modal-actions"><button type="button" className="ghost" onClick={()=>{setShowForm(false);setEditing(null);}}>انصراف</button><button className="primary" type="submit">ذخیره جلسه</button></div>
    </form></div>}
  </div>;
}

function SessionList({ sessions, onOpen, onEdit, onDelete, now }: { sessions: Session[]; onOpen:(id:string)=>void; onEdit:(s:Session)=>void; onDelete:(id:string)=>void; now:number }) {
  if (!sessions.length) return <div className="empty panel"><BookOpen size={22}/><p>هنوز جلسه‌ای ثبت نشده است.</p><span className="muted">برای شروع، یک جلسه جدید بساز.</span></div>;
  return <div className="session-list">{sessions.map(s=><div className="session-item panel" key={s.id}>
    <button className="session-main" onClick={()=>onOpen(s.id)}><strong>{s.subject}</strong><span className="muted">{s.topic}</span></button>
    <div className="session-meta"><span>{formatDuration(stopwatchValue(s,now))}</span><span>{s.testCount ?? 0} تست</span></div>
    <div className="item-actions"><button className="icon-button" title="ویرایش" onClick={()=>onEdit(s)}><Pencil size={15}/></button><button className="icon-button danger-icon" title="حذف" onClick={()=>onDelete(s.id)}><Trash2 size={15}/></button></div>
  </div>)}</div>;
}
