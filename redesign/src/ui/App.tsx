import { ArrowLeft, Download, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { loadKernel, type Analysis, type Assist, type KernelAction, type TrainingKernel } from '../kernel/index.ts';
import { createProject, type Project } from '../station/project.ts';
import { newQuestion, overridesOf, sessionRequest, type Question } from '../station/question.ts';
import { component, deviceName } from '../station/station.ts';
import { Bench } from './Bench.tsx';
import { Circuit } from './Circuit.tsx';
import { fromEvidence, fromTruth } from './derive.ts';
import { ExportDialog, ImportDialog, nameOf } from './PackDialogs.tsx';
import { Segmented } from './parts.tsx';
import { useClock, useSession } from './session.ts';
import { Site, type Focus } from './Site.tsx';
import { KEY, loadProject, saveProject } from './store.ts';
import { Student } from './Student.tsx';
import { Teacher } from './Teacher.tsx';
import { faultHost } from './text.ts';

type Pane = 'site' | 'circuit' | 'panel';
interface Notice {
  text: string;
  bad?: boolean;
  undo?: () => void;
  /** 撤销会换回整套题，动手改过新题之后就不能再给 */
  whole?: boolean;
}

export function App() {
  const [kernel, setKernel] = useState<TrainingKernel | null>(null);
  const [saved] = useState(loadProject);
  const [project, setProject] = useState(saved.project);
  /** 整套题换掉就加一：新旧两套的题号常常一样，站体和内容却不同 */
  const [epoch, setEpoch] = useState(0);
  const [qid, setQid] = useState(project.questions[0]!.id);
  const [run, setRun] = useState<{ assist: Assist; attempt: number } | null>(null);
  const [focus, setFocus] = useState<Focus>({ cabinet: 'S', deviceId: null });
  const [analysis, setAnalysis] = useState<{ session: string; now: Analysis | null; before: Analysis | null }>({ session: '', now: null, before: null });
  const [operated, setOperated] = useState<{ session: string; ids: ReadonlySet<string> }>({ session: '', ids: new Set() });
  const [showTruth, setShowTruth] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(saved.warning ? { text: saved.warning, bad: true } : null);
  const [dialog, setDialog] = useState<'import' | 'export' | null>(null);
  const [pane, setPane] = useState<Pane>('site');
  /** 平板上现场一直看得到，只有回路和题目在切换 */
  const tablet = useMedia('(min-width: 901px) and (max-width: 1180px)');
  const shown = tablet && pane === 'site' ? 'circuit' : pane;
  const q = project.questions.find((x) => x.id === qid) ?? project.questions[0]!;

  useEffect(() => void loadKernel().then(setKernel), []);
  const unsaved = useRef(false);
  useEffect(() => {
    if (saveProject(project) || unsaved.current) return;
    unsaved.current = true;
    setNotice({ text: '浏览器不让保存，关掉页面题目就没了。要留着，先导出。', bad: true });
  }, [project]);
  useEffect(() => {
    const warn = (e: StorageEvent) => {
      if (e.key === KEY) setNotice({ text: '另一个窗口也在改题目，后保存的会盖掉先保存的。请只留一个窗口。', bad: true });
    };
    addEventListener('storage', warn);
    return () => removeEventListener('storage', warn);
  }, []);

  const key = `${epoch}|${q.id}|${run ? `${run.assist}${run.attempt}` : 'edit'}`;
  const [snapshot, act] = useSession(kernel, key, () =>
    sessionRequest(q, run ? 'student' : 'teacher', run?.assist ?? 'learn', project.station),
  );
  useClock(act, Boolean(snapshot) && snapshot?.phase !== 'submitted');

  // 老师改一处就立刻重算，留住改之前的结果用来对照
  const rows = JSON.stringify(overridesOf(q));
  const solved = useRef({ session: '', key: '', rows: '' });
  useEffect(() => {
    if (snapshot?.role !== 'teacher') return;
    const last = solved.current;
    const fresh = last.session !== snapshot.sessionId;
    // 题目换了而快照还是上一题的：等新会话，否则会拿两道题互相对照
    if (!fresh && (last.key !== key || last.rows === rows)) return;
    solved.current = { session: snapshot.sessionId, key, rows };
    if (!fresh) act({ type: 'setOverrides', overrides: JSON.parse(rows) });
    const event = act({ type: 'analyze' })?.events.find((e) => e.type === 'analysis');
    if (event) setAnalysis((a) => ({ session: snapshot.sessionId, now: event.analysis, before: fresh ? null : a.now }));
  }, [snapshot?.sessionId, snapshot?.role, key, rows, act]);

  if (!kernel || !snapshot) return null;
  const student = snapshot.role === 'student';

  const patch = (change: Partial<Question>) => {
    setProject((p) => ({ ...p, questions: p.questions.map((x) => (x.id === q.id ? { ...x, ...change } : x)) }));
    const moved = change.fault && q.fault && (change.fault.targetId !== q.fault.targetId || change.fault.faultCode !== q.fault.faultCode);
    if (moved && (q.explanation.trim() || q.hints.length)) setNotice({ text: '换了故障，工单、提示和讲解还是原来的，记得到「题面」里改。' });
    else setNotice((n) => (n?.whole ? null : n));
  };

  const perform = (action: KernelAction): boolean => {
    const r = act(action);
    if (!r) return false;
    if (r.refusal) {
      setNotice({ text: r.refusal.violation ? `违规：${r.refusal.message}` : r.refusal.message, bad: r.refusal.violation });
      return false;
    }
    // 表笔搭着时双切一动会自动重测，不能把刚弹出的提示冲掉
    if (action.type !== 'probe') setNotice(null);
    if (action.type === 'operate') {
      setOperated((o) => ({ session: snapshot.sessionId, ids: new Set([...(o.session === snapshot.sessionId ? o.ids : []), action.deviceId]) }));
    }
    if (action.type === 'repair') setNotice({ text: `${deviceName(action.deviceId)}处理完毕。` });
    if (action.type === 'report') setNotice({ text: '已上报调度。' });
    return true;
  };

  /** 窄屏一次只显示一栏：学员点设备是要去现场看，老师点设备是要给它设故障 */
  const select = (id: string) => {
    setFocus({ cabinet: component(id)?.cabinet ?? focus.cabinet, deviceId: id });
    setPane(student ? 'site' : 'panel');
  };
  const open = (id: string) => {
    setQid(id);
    setFocus({ cabinet: 'S', deviceId: null });
    // 删完题常会先翻翻别的题，撤销要一直等着
    setNotice((n) => (n?.undo && !n.whole ? n : null));
  };
  const start = (assist: Assist) => {
    if (!q.fault) {
      setNotice({ text: '这道题还没有设故障，先设一处再试做。' });
      setPane('panel');
      return;
    }
    setRun((r) => ({ assist, attempt: (r?.attempt ?? 0) + 1 }));
    setFocus({ cabinet: 'S', deviceId: null });
    setShowTruth(false);
    setNotice(null);
    setPane('panel');
  };
  const add = () => {
    const { questions } = project;
    let n = questions.length + 1;
    const idOf = () => `Q${String(n).padStart(2, '0')}`;
    while (questions.some((x) => x.id === idOf())) n++;
    const id = idOf();
    const same = questions.filter((x) => x.title.startsWith('新题目')).length;
    setProject((p) => ({ ...p, questions: [...p.questions, newQuestion(id, same ? { title: `新题目 ${same + 1}` } : {})] }));
    open(id);
    // 新题可能用了刚删掉那道的题号，不能再把旧题放回来
    setNotice(null);
  };
  const remove = () => {
    const at = project.questions.indexOf(q);
    const rest = project.questions.toSpliced(at, 1);
    setProject((p) => ({ ...p, questions: rest }));
    open(rest[Math.min(at, rest.length - 1)]!.id);
    setNotice({
      text: `已删除「${nameOf(q)}」。`,
      // 只把这道题放回去：删除之后对别的题做的修改要留着
      undo: () => {
        setProject((p) => ({ ...p, questions: p.questions.toSpliced(at, 0, q) }));
        open(q.id);
      },
    });
  };
  const swap = (next: Project, id: string) => {
    setProject(next);
    setEpoch((n) => n + 1);
    setRun(null);
    open(id);
  };
  const replace = (next: Project, done: string) => {
    const kept = project;
    swap(next, next.questions[0]!.id);
    setNotice({ text: `${done} ${next.questions.length} 道题，替换了原来的 ${kept.questions.length} 道。`, undo: () => swap(kept, q.id), whole: true });
  };

  const current = analysis.session === snapshot.sessionId;
  const truthOn = !student || snapshot.report !== null || (showTruth && snapshot.truth !== null);
  const ids = operated.session === snapshot.sessionId ? operated.ids : new Set<string>();
  const drawing = truthOn && snapshot.truth ? fromTruth(snapshot) : fromEvidence(snapshot, ids);
  const faults = truthOn ? (snapshot.truth?.rootDevices ?? []) : [];

  return (
    <div className="app" data-role={snapshot.role} data-pane={shown}>
      <header>
        <h1>箱变排故</h1>
        {student ? (
          <p className="title">{nameOf(q)}</p>
        ) : (
          <div className="questions">
            <select aria-label="题目" value={q.id} onChange={(e) => open(e.target.value)}>
              {project.questions.map((x) => <option key={x.id} value={x.id}>{nameOf(x)}</option>)}
            </select>
            <button type="button" className="icon" aria-label="新建题目" title="新建题目" onClick={add}><Plus size={18} aria-hidden /></button>
            <button type="button" className="icon" aria-label="删除题目" title={project.questions.length === 1 ? '至少要留一道题' : '删除题目'} disabled={project.questions.length === 1} onClick={remove}><Trash2 size={17} aria-hidden /></button>
          </div>
        )}
        <div className="commands">
          {student ? (
            <button type="button" onClick={() => { setRun(null); open(q.id); }}><ArrowLeft size={17} aria-hidden /> 返回出题</button>
          ) : (
            <>
              <button type="button" onClick={() => setDialog('import')}><Upload size={17} aria-hidden /> <span>导入</span></button>
              <button type="button" onClick={() => setDialog('export')}><Download size={17} aria-hidden /> <span>导出</span></button>
              <button type="button" className="primary" onClick={() => start(q.modes.includes('practice') ? 'practice' : q.modes[0]!)}><Play size={16} aria-hidden /> 试做</button>
            </>
          )}
        </div>
      </header>

      <nav className="panes" aria-label="切换区域">
        <Segmented<Pane> label="显示哪一块" value={shown} options={[...(tablet ? [] : [['site', '现场'] as [Pane, string]]), ['circuit', '回路'], ['panel', student ? '记录' : '题目']]} onChange={setPane} />
      </nav>

      <main>
        <div className="col site-col">
          <Site
            snapshot={snapshot}
            feeds={drawing.feeds}
            focus={focus}
            faults={faults}
            onFocus={(cabinet, deviceId = null) => {
              setFocus({ cabinet, deviceId });
              if (student && deviceId && !snapshot.report && snapshot.devices[deviceId]) perform({ type: 'look', deviceId });
            }}
          />
          <Bench
            key={snapshot.sessionId}
            cabinet={focus.cabinet}
            snapshot={snapshot}
            feeds={drawing.feeds}
            selected={focus.deviceId}
            teacher={!student}
            onSelect={select}
            perform={perform}
            say={(text) => setNotice({ text })}
          />
        </div>

        <div className="col circuit-col">
          <div className="row between">
            <h2>{truthOn ? '实际带电情况' : '你测到的带电情况'}</h2>
            {student && !snapshot.report && snapshot.truth && (
              <label className="check">
                <input type="checkbox" checked={showTruth} onChange={(e) => setShowTruth(e.target.checked)} />
                看实际情况
              </label>
            )}
          </div>
          <div className="circuit" role="region" aria-label="回路图" tabIndex={0}>
            <Circuit
              {...drawing}
              selected={truthOn && !student ? (focus.deviceId && faultHost(focus.deviceId)) : focus.deviceId}
              faults={faults}
              onSelect={select}
              description={truthOn ? '颜色表示由哪一路供电' : '测过的地方才有颜色'}
            />
          </div>
          <Legend measured={!truthOn} />
        </div>

        <div className="col panel-col">
          {student ? (
            <Student
              key={snapshot.sessionId}
              question={q}
              snapshot={snapshot}
              assist={snapshot.assist}
              onAssist={start}
              onSelect={select}
              perform={perform}
              onRetry={() => start(snapshot.assist)}
            />
          ) : (
            <Teacher key={key} question={q} rule={project.station.rules.find((r) => r.gateType === 'PRIORITY')!.params} onChange={patch} selected={focus.deviceId && (faultHost(focus.deviceId) ?? focus.deviceId)} onSelect={select} now={current ? analysis.now : null} before={current ? analysis.before : null} />
          )}
        </div>
      </main>

      <div className="notice" role="status" data-bad={notice?.bad || undefined}>
        {notice && (
          <>
            <span>{notice.text}</span>
            {notice.undo && <button type="button" className="small" onClick={() => { notice.undo!(); setNotice(null); }}>撤销</button>}
            <button type="button" className="icon" aria-label="关闭提示" onClick={() => setNotice(null)}><X size={16} aria-hidden /></button>
          </>
        )}
      </div>

      <ExportDialog open={dialog === 'export'} onClose={() => setDialog(null)} onOpen={(id) => { setDialog(null); open(id); setPane('panel'); }} project={project} kernel={kernel} onDone={(name) => { setDialog(null); setNotice({ text: `已下载 ${name}` }); }} />
      <ImportDialog open={dialog === 'import'} onClose={() => setDialog(null)} onImport={(p) => replace(p, '已导入')} onReset={() => replace(createProject(), '已恢复样例')} />
    </div>
  );
}

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}

function Legend({ measured }: { measured: boolean }) {
  const items: [feed: string, stroke: string, text: string][] = [
    ['I', 'live', '一级贯通供电'],
    ['II', 'live', '综合贯通供电'],
    ...(measured
      ? ([['I', 'low', '电压偏低'], ['I', 'lit', '灯亮，没量过'], ['none', 'unlit', '灯灭，没量过'], ['none', 'dead', '量过，没电'], ['none', 'unknown', '没测过']] as [string, string, string][])
      : ([['I', 'low', '电压偏低'], ['I', 'float', '断相后串回来的电'], ['none', 'dead', '没电']] as [string, string, string][])),
  ];
  return (
    <ul className="legend">
      {items.map(([feed, stroke, text]) => (
        <li key={text}>
          <svg width="34" height="10" aria-hidden="true"><g className="wire" data-feed={feed}><path d="M1 5H33" data-stroke={stroke} /></g></svg>
          {text}
        </li>
      ))}
    </ul>
  );
}
