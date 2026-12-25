import { useEffect, useId, useState } from 'react';
import type { Assist, Report, Snapshot } from '../kernel/index.ts';
import { CAUSES } from '../station/faults.ts';
import { knownConditions, type Question } from '../station/question.ts';
import type { Perform } from './Bench.tsx';
import { Segmented } from './parts.tsx';
import { ASSIST, evidenceValue, seconds, testDevice, testLabel } from './text.ts';

interface StudentProps {
  question: Question;
  snapshot: Snapshot;
  assist: Assist;
  onAssist(a: Assist): void;
  onSelect(id: string): void;
  perform: Perform;
  onRetry(): void;
}

const causeLabel = (id: string) => CAUSES.find((c) => c.id === id)?.label ?? '';

export function Student(props: StudentProps) {
  const { question: q, snapshot: s, assist, onAssist, perform } = props;
  const modes = q.modes.map((m) => [m, ASSIST[m]] as const);
  const [next, setNext] = useState<Assist | null>(null);
  const [timeUp, setTimeUp] = useState(false);
  const begun = !s.report && (s.evidence.length > 0 || s.conclusion !== '');
  return (
    <>
      <div className="row between">
        <Segmented<Assist> label="做题方式" value={assist} options={modes} onChange={(m) => (begun ? setNext(m) : onAssist(m))} />
        {assist === 'exam' && !s.report && (
          <Countdown
            minutes={q.minutes}
            onEnd={() => {
              setTimeUp(true);
              perform({ type: 'submit' });
            }}
          />
        )}
      </div>
      {next && begun && (
        <Confirm text={`换成${ASSIST[next]}要从头开始，现在的记录会清空。`} yes={`换成${ASSIST[next]}`} no="接着做" onYes={() => onAssist(next)} onNo={() => setNext(null)} />
      )}
      {s.report ? <Result {...props} report={s.report} timeUp={timeUp} /> : <Investigate {...props} />}
    </>
  );
}

function Confirm({ text, yes, no, onYes, onNo }: { text: string; yes: string; no: string; onYes(): void; onNo(): void }) {
  return (
    <section role="alert">
      <p>{text}</p>
      <div className="row">
        <button type="button" onClick={onYes}>{yes}</button>
        {/* 交卷按钮常在栏底，追问会落在屏幕外；聚焦能把它带进视野 */}
        <button type="button" className="primary" autoFocus onClick={onNo}>{no}</button>
      </div>
    </section>
  );
}

function Countdown({ minutes, onEnd }: { minutes: number; onEnd(): void }) {
  const [end] = useState(() => Date.now() + minutes * 60_000);
  const [left, setLeft] = useState(minutes * 60);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [end]);
  useEffect(() => {
    if (left === 0) onEnd();
  }, [left === 0]);
  return <span className="countdown" role="timer">剩 {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

function Investigate({ question: q, snapshot: s, assist, onSelect, perform }: StudentProps) {
  const [hints, setHints] = useState(0);
  const tips = q.hints.filter((h) => h.trim());
  const timer = s.timers[0];
  const known = knownConditions(q);
  return (
    <>
      <section>
        <h2>工单</h2>
        <p className="ticket">{q.ticket || '老师没有写工单。'}</p>
        {known.length > 0 && <p>已知：{known.join('；')}。</p>}
        {assist !== 'exam' && tips.length > 0 && (
          <>
            {hints > 0 && (
              <ol className="hints">
                {tips.slice(0, hints).map((h, i) => <li key={i}>{h}</li>)}
              </ol>
            )}
            {hints < tips.length && (
              <button type="button" className="small" onClick={() => setHints(hints + 1)}>
                {hints ? '再给一条提示' : '给我提示'}
              </button>
            )}
          </>
        )}
      </section>

      {timer && (
        <section className="timer" role="timer">
          <span>{timer.label}，剩 {seconds(timer.remainingMs)}</span>
          <button type="button" className="small" onClick={() => perform({ type: 'skipTimers' })}>跳过等待</button>
        </section>
      )}

      <section>
        <h2>记录</h2>
        {s.evidence.length === 0 ? (
          <p className="hint">还没有记录。先到现场看双切柜。</p>
        ) : (
          <ol className="evidence" reversed>
            {s.evidence.toReversed().map((e) => (
              <li key={e.id}>
                <time>{e.clock}</time>
                <button type="button" className="link" onClick={() => onSelect(testDevice(e.testId))}>{testLabel(e.testId)}</button>
                <b>{evidenceValue(e.testId, e.value)}</b>
                {e.rulesOut.length > 0 && <small>排除 {e.rulesOut.length} 个原因</small>}
              </li>
            ))}
          </ol>
        )}
        {s.violations.map((v, i) => (
          <p key={i} className="warn"><time>{v.clock}</time> 违规：{v.message}</p>
        ))}
      </section>

      <Conclude snapshot={s} exam={assist === 'exam'} perform={perform} />
    </>
  );
}

/** 下完结论之后去哪里、做什么 */
function nextStep(id: string): string {
  const c = CAUSES.find((x) => x.id === id);
  if (c?.remedy === 'report') return '线路不归站内修。到 RTU 远动柜点这条线路的电话，上报调度，再交卷。';
  if (c?.remedy === 'operate') return c.deviceId === 'ATS' ? '到双切柜把工作方式转到自投自复，等它自己切回主用，再交卷。' : '到现场把它合上，恢复供电，再交卷。';
  return /^(FU|FS|T\d|Q40)/.test(c?.deviceId ?? '') ? '到现场隔离、处理、恢复供电，再交卷。' : '到现场处理好，恢复供电，再交卷。';
}

function Conclude({ snapshot: s, exam, perform }: { snapshot: Snapshot; exam: boolean; perform: Perform }) {
  const [picked, setPicked] = useState(s.conclusion);
  const [asking, setAsking] = useState(false);
  const name = useId();
  const open = s.suspects?.filter((c) => !c.ruledOutBy) ?? [];
  const out = s.suspects?.filter((c) => c.ruledOutBy) ?? [];
  // 选好之后又被新记录排除：单子上已经看不见它，不能再让它当结论
  const choice = s.suspects && !open.some((c) => c.causeId === picked) ? '' : picked;
  const refuted = out.some((c) => c.causeId === s.conclusion);
  const doubt = choice && choice !== s.conclusion ? `选好的原因还没有点“${s.conclusion ? '改结论' : '下结论'}”。`
    : !s.conclusion ? '还没有下结论。'
    : refuted ? '你的结论已经被后来的记录排除。'
    : s.timers.length ? '双切还在延时，供电方式还会变。' : '';
  return (
    <section>
      <h2>原因</h2>
      {s.suspects ? (
        <>
          <p>{open.length ? `还有 ${open.length} 个原因说得通。` : '没有原因说得通了，检查一下记录。'}</p>
          <fieldset className="suspects">
            <legend className="sr-only">选一个原因作为结论</legend>
            {open.map((c) => (
              <label key={c.causeId}>
                <input type="radio" name={name} checked={choice === c.causeId} onChange={() => setPicked(c.causeId)} />
                <span>{c.label}</span>
              </label>
            ))}
          </fieldset>
          {out.length > 0 && (
            <details>
              <summary>已排除 {out.length} 个</summary>
              <ul className="ruled-out">
                {out.map((c) => {
                  const e = s.evidence.find((x) => x.id === c.ruledOutBy);
                  return <li key={c.causeId}><s>{c.label}</s>{e && <small>{testLabel(e.testId)} {evidenceValue(e.testId, e.value)}</small>}</li>;
                })}
              </ul>
            </details>
          )}
        </>
      ) : (
        <label className="stack">
          选择结论
          <select value={choice} onChange={(e) => setPicked(e.target.value)}>
            <option value="">还没有结论</option>
            {['一级贯通', '综合贯通', ''].map((side) => (
              <optgroup key={side} label={side || '双切、馈线和远动'}>
                {CAUSES.filter((c) => (side ? c.label.startsWith(side) : !/^(一级|综合)贯通：/.test(c.label))).map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        <button type="button" disabled={!choice || choice === s.conclusion} onClick={() => perform({ type: 'conclude', causeId: choice })}>
          {s.conclusion ? '改结论' : '下结论'}
        </button>
        <button type="button" className={s.conclusion ? 'primary' : undefined} onClick={() => (doubt ? setAsking(true) : perform({ type: 'submit' }))}>交卷</button>
      </div>
      {asking && doubt && <Confirm text={`${doubt}确定现在交卷吗？`} yes="确定交卷" no="接着查" onYes={() => perform({ type: 'submit' })} onNo={() => setAsking(false)} />}
      {s.conclusion && (
        <p className="hint" role="status">
          {`结论：${causeLabel(s.conclusion)}。`}
          {/* 考核只说通用流程：把去处写细，等于替学员答了处置 */}
          {exam ? '接着处置：站内的到现场处理，线路的到 RTU 远动柜上报调度。做完再交卷。' : refuted ? '后来的记录已经排除它，重新选一个。' : nextStep(s.conclusion)}
        </p>
      )}
    </section>
  );
}

function Result({ question: q, snapshot: s, report: r, timeUp, onSelect, onRetry }: StudentProps & { report: Report; timeUp: boolean }) {
  const testOf = new Map(s.evidence.map((e) => [e.id, e.testId]));
  // 原因已经排到最少之后，再看的都是操作和复核，不逐条列
  const last = r.trace.findLastIndex((t) => t.rulesOut.length > 0);
  const steps = last < 0 ? r.trace : r.trace.slice(0, last + 1);
  return (
    <>
      <section>
        <h2>成绩</h2>
        <p className="score">
          <b>{r.score}</b> 分，{r.passed ? '及格' : `不及格（${r.passScore} 分及格）`}
        </p>
        {timeUp && <p role="status">时间到，已自动交卷。</p>}
        <table className="scores">
          <tbody>
            {r.items.map((i) => (
              <tr key={i.id}>
                <th scope="row">{i.name}<small>{i.feedback}</small></th>
                <td>{i.got} / {i.max}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="primary" onClick={onRetry}>再做一次</button>
      </section>
      <section>
        <h2>真正的原因</h2>
        <p><b>{causeLabel(r.actualCauseId)}</b></p>
        {!r.correct && <p>{r.answerCauseId ? `你的结论：${causeLabel(r.answerCauseId)}` : '你没有下结论。'}</p>}
        {q.explanation && <p>{q.explanation}</p>}
      </section>
      <section>
        <h2>你是怎么查的</h2>
        {r.trace.length === 0 && <p className="hint">没有取得任何证据。</p>}
        <p>到场时有 {r.suspectCount} 个原因说得通。</p>
        <ol className="trace">
          {steps.map((t) => {
            const testId = testOf.get(t.evidenceId) ?? '';
            return (
              <li key={t.evidenceId} data-useful={t.rulesOut.length > 0 || undefined}>
                <span>{testLabel(testId)}</span> <b>{evidenceValue(testId, t.value)}</b>
                <small>{t.rulesOut.length ? `排除 ${t.rulesOut.length} 个，剩 ${t.remaining} 个` : '没有排除新的原因'}</small>
              </li>
            );
          })}
        </ol>
        {r.unresolved.length > 0 && <p>还没排除的：{r.unresolved.map(causeLabel).join('；')}。</p>}
        {steps.length < r.trace.length && <p className="hint">之后又记录了 {r.trace.length - steps.length} 处，用于操作和复核。</p>}
      </section>
      {r.keyTests.length > 0 && (
        <section>
          <h2>最少只要这几步</h2>
          <ol className="keys">
            {r.keyTests.map((k) => (
              <li key={k.testId}>
                <button type="button" className="link" onClick={() => onSelect(testDevice(k.testId))}>{testLabel(k.testId)}</button>
                <small>排除 {k.rulesOut.length} 个</small>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
