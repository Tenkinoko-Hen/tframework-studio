import { useState } from 'react';
import type { Analysis, Assist, AtsMode, Observation, Params } from '../kernel/index.ts';
import { ATS_CONDITIONS, faultOption, FAULTS, makeOverride, type FaultParam } from '../station/faults.ts';
import { knownConditions, type Question } from '../station/question.ts';
import { deviceName } from '../station/station.ts';
import { Segmented } from './parts.tsx';
import { ASSIST, MODE } from './text.ts';

type Tab = 'fault' | 'text' | 'score';

interface TeacherProps {
  question: Question;
  /** 站体自带的双切设置，题目没写的条件以它为准 */
  rule: Params;
  onChange(patch: Partial<Question>): void;
  selected: string | null;
  onSelect(id: string): void;
  now: Analysis | null;
  before: Analysis | null;
}

export function Teacher(props: TeacherProps) {
  const [tab, setTab] = useState<Tab>('fault');
  return (
    <>
      <Segmented<Tab> label="编辑哪一部分" value={tab} options={[['fault', '故障与条件'], ['text', '题面'], ['score', '评分']]} onChange={setTab} />
      {tab === 'fault' && <FaultTab {...props} />}
      {tab === 'text' && <TextTab {...props} />}
      {tab === 'score' && <ScoreTab {...props} />}
    </>
  );
}

function ParamRow({ param, params, rule = {}, onChange }: { param: FaultParam; params: Params; rule?: Params; onChange(p: Params): void }) {
  const value = String(params[param.key] ?? rule[param.key] ?? param.options[0]!.value);
  const options = param.options.map((o) => [o.value, o.label] as const);
  // 导入的包可以带这里没有的取值（手动、80%），不列出来就会一个都没选中
  if (!options.some(([v]) => v === value)) options.push([value, param.key === 'uvPct' ? `${value}%` : (MODE[value as AtsMode] ?? value)]);
  return <Segmented showLabel label={param.label} value={value} options={options} onChange={(v) => onChange({ ...params, [param.key]: v })} />;
}

/** 这两处故障说的就是工作方式被人动过，现场以故障为准 */
const FAULT_MODE: Record<string, AtsMode> = { hold_II: 'auto-hold', manual_II: 'manual' };

function FaultTab({ question: q, rule, onChange, selected, onSelect, now, before }: TeacherProps) {
  const target = selected ?? q.fault?.targetId ?? null;
  const options = target ? FAULTS[target] : undefined;
  const mine = q.fault?.targetId === target ? q.fault : null;
  const active = mine && faultOption(mine.targetId, mine.faultCode);
  const mode = q.fault && FAULT_MODE[q.fault.faultCode];
  return (
    <>
      <section>
        <h2>故障</h2>
        {q.fault && !mine && (
          <p>
            已设：
            <button type="button" className="link" onClick={() => onSelect(q.fault!.targetId)}>
              {deviceName(q.fault.targetId)}，{faultOption(q.fault.targetId, q.fault.faultCode)?.label}
            </button>
          </p>
        )}
        {!target && <p className="hint">在回路图或现场点一台设备，给它设故障。</p>}
        {target && !options && <p className="hint">{deviceName(target)}不设故障，换一台设备。</p>}
        {target && options && (
          <fieldset className="faults">
            <legend>{deviceName(target)}</legend>
            <label>
              <input
                type="radio"
                name="fault"
                checked={!mine}
                onChange={() => {
                  // 没点选过设备时，这一组是跟着故障显示的；不先选中它，故障一去掉整组就不见了
                  onSelect(target);
                  onChange({ fault: null });
                }}
              />
              <span>正常</span>
            </label>
            {options.map((o) => (
              <label key={o.code}>
                <input type="radio" name="fault" checked={mine?.faultCode === o.code} onChange={() => onChange({ fault: makeOverride(target, o.code) })} />
                <span>
                  {o.label}
                  <small>{o.effect}</small>
                </span>
              </label>
            ))}
            {q.fault && !mine && <p className="hint">一道题只设一处故障。在这里选了，会替换原来那处。</p>}
          </fieldset>
        )}
        {mine && active?.params?.map((p) => (
          <ParamRow key={p.key} param={p} params={mine.params} onChange={(params) => onChange({ fault: { ...mine, params } })} />
        ))}
      </section>

      <section>
        <h2>双切条件</h2>
        {mode && <p className="hint">这处故障把工作方式变成了{MODE[mode]}。下面选的是平时的设置。</p>}
        {ATS_CONDITIONS.map((c) => (
          <ParamRow key={c.key} param={c} params={q.conditions} rule={rule} onChange={(conditions) => onChange({ conditions })} />
        ))}
        <Segmented
          showLabel
          label="备用线路"
          value={q.backupDead ? 'dead' : 'live'}
          options={[['live', '有电'], ['dead', '停电']]}
          onChange={(v) => onChange({ backupDead: v === 'dead' })}
        />
      </section>

      {now && <Effect now={now} before={before} faulty={q.fault !== null} onSelect={onSelect} />}
    </>
  );
}

/** 老师最先关心的几处，排在前面 */
const ORDER = ['L_II_ON', 'L_I_OK', 'TP_LV1', 'M_TR', 'M_BUS', 'TP_BUS', 'READY', 'QF103', 'FF103', 'VP103', 'TP_T1', 'Q401'];
const rank = (o: Observation) => (ORDER.indexOf(o.deviceId) + ORDER.length + 1) % (ORDER.length + 1);
const byRank = (a: Observation, b: Observation) => rank(a) - rank(b);

const LOADS = { ok: '负载正常', low: '负载电压不足', off: '负载全部断电', partial: '部分负载断电' };
const headline = ({ headline: h }: Analysis) => `${LOADS[h.loads]}，双切${h.ats === 'O' ? '没有合闸' : `指示在${h.ats === 'I' ? '主用' : '备用'}侧`}${h.rtuOnline ? '' : '，调度收不到信号'}`;

function Effect({ now, before, faulty, onSelect }: { now: Analysis; before: Analysis | null; faulty: boolean; onSelect(id: string): void }) {
  const old = new Map(before?.observations.map((o) => [o.testId, o.now]));
  const moved = before ? now.observations.filter((o) => old.get(o.testId) !== o.now).sort(byRank) : [];
  const abnormal = now.observations.filter((o) => o.changed).sort(byRank);
  return (
    <>
      <section aria-live="polite">
        <h2>学员会看到</h2>
        <dl className="headline">
          {before && headline(before) !== headline(now) && (
            <>
              <dt>刚才</dt>
              <dd className="was">{headline(before)}</dd>
            </>
          )}
          <dt>现在</dt>
          <dd>{headline(now)}</dd>
        </dl>
        {before && moved.length === 0 && <p>这次改动没有影响，和刚才一样。</p>}
        {moved.length > 0 && (
          <Rows caption={`这次改动影响 ${moved.length} 处`} rows={moved} left={(o) => old.get(o.testId) ?? ''} head="刚才" onSelect={onSelect} />
        )}
        {abnormal.length > 0 ? (
          <details open={!moved.length}>
            <summary>和正常时不同的 {abnormal.length} 处</summary>
            <Rows rows={abnormal} left={(o) => o.normal} head="正常" onSelect={onSelect} />
          </details>
        ) : (
          <p className={faulty ? 'warn' : 'hint'}>
            {faulty ? '设了故障，现场却和平时一样，学员查不出来。换一处故障，或者改双切条件。' : '还没有设故障，现场就是平时的样子。'}
          </p>
        )}
      </section>

      {now.causeId && (
        <section>
          <h2>够不够推理</h2>
          {now.confusable.length ? (
            <p>到场时，另有 {now.confusable.length} 个原因现象相同，学员要靠证据排除。</p>
          ) : (
            <p>到场时的现象只有这一个原因说得通，题目偏简单。</p>
          )}
          {now.keyTests.length > 0 && (
            <>
              <h3>最少要取得</h3>
              <ol className="keys">
                {now.keyTests.map((k) => (
                  <li key={k.testId}>
                    <span>{k.label}</span> <b>{brief(k.testId, k.now)}</b>
                    <small>{k.rulesOut.length ? `排除 ${k.rulesOut.length} 个` : '要和其他几条合起来看'}</small>
                  </li>
                ))}
              </ol>
            </>
          )}
          {now.indistinct.length > 0 && (
            <div className="warn">
              <p>有 {now.indistinct.length} 个原因现象完全相同，学员怎么查都分不开。换一处故障，或者改双切条件：</p>
              <ul className="plain">
                {now.indistinct.map((id) => <li key={id}>{now.confusable.find((c) => c.causeId === id)?.label}</li>)}
              </ul>
            </div>
          )}
          {now.confusable.length > now.indistinct.length && (
            <details>
              <summary>容易混淆的原因</summary>
              <ul className="plain">
                {now.confusable.filter((c) => !now.indistinct.includes(c.causeId)).map((c) => <li key={c.causeId}>{c.label}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}
    </>
  );
}

function Rows({ rows, left, head, caption, onSelect }: { rows: Observation[]; left(o: Observation): string; head: string; caption?: string; onSelect(id: string): void }) {
  return (
    <table className="diff">
      {caption && <caption>{caption}</caption>}
      <thead>
        <tr>
          <th scope="col">位置</th>
          <th scope="col">{head}</th>
          <th scope="col">现在</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((o) => {
          const [was, is] = [brief(o.testId, left(o)), brief(o.testId, o.now)];
          return (
            <tr key={o.testId}>
              <th scope="row">
                <button type="button" className="link" onClick={() => onSelect(o.deviceId)}>{deviceName(o.deviceId)}</button>
              </th>
              <td>{was}</td>
              <td><b>{was === is ? '内容变了' : is}</b></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 事件记录整串放不进表格，里面还有设备编号，只说条数 */
const brief = (testId: string, text: string) =>
  testId !== 'look:SOE' ? text.replaceAll(' / ', '/') : text === '无事件' ? '无' : `${text.split('；').length} 条`;

function TextTab({ question: q, onChange }: TeacherProps) {
  const known = knownConditions(q);
  // 边打边删空行，回车就换不了行；等离开输入框再收拾
  const tidy = () => q.hints.some((h) => !h.trim()) && onChange({ hints: q.hints.filter((h) => h.trim()) });
  return (
    <section className="form">
      <label>
        标题
        <input value={q.title} maxLength={40} onChange={(e) => onChange({ title: e.target.value })} />
      </label>
      <label>
        工单
        <textarea rows={5} value={q.ticket} onChange={(e) => onChange({ ticket: e.target.value })} />
        <small>
          写学员到场前知道的现象，不要写出原因。
          {known.length ? `已知条件会自动列在工单下面：${known.join('，')}。` : '双切条件或备用线路改过的话，会自动列在工单下面，不用写。'}
        </small>
      </label>
      <label>
        提示，一行一条
        <textarea rows={6} value={q.hints.join('\n')} onChange={(e) => onChange({ hints: e.target.value.split('\n') })} onBlur={tidy} />
        <small>学习和练习时逐条给出，考核时不给。</small>
      </label>
      <label>
        讲解
        <textarea rows={6} value={q.explanation} onChange={(e) => onChange({ explanation: e.target.value })} />
        <small>交卷后显示。</small>
      </label>
    </section>
  );
}

/** 不能边打边改正：把 15 删空会立刻变成 1，再打 20 就成了 120。离开输入框时才显示归位后的数。 */
function NumberInput({ value, min, max, label, onChange }: { value: number; min: number; max: number; label?: string; onChange(n: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))));
      }}
      onBlur={() => setDraft(null)}
      // 光标还在框里时滚动页面，浏览器会悄悄改掉分数
      onWheel={(e) => e.currentTarget.blur()}
    />
  );
}

function ScoreTab({ question: q, onChange }: TeacherProps) {
  const total = q.scoring.reduce((n, s) => n + s.score, 0);
  return (
    <section className="form">
      <fieldset className="modes">
        <legend>学员可以用的模式</legend>
        {(Object.keys(ASSIST) as Assist[]).map((m) => (
          <label key={m} className="check">
            <input
              type="checkbox"
              checked={q.modes.includes(m)}
              disabled={q.modes.length === 1 && q.modes[0] === m}
              onChange={(e) => onChange({ modes: (Object.keys(ASSIST) as Assist[]).filter((x) => (x === m ? e.target.checked : q.modes.includes(x))) })}
            />
            {ASSIST[m]}
          </label>
        ))}
      </fieldset>
      <table className="scores">
        <caption>得分项</caption>
        <tbody>
          {q.scoring.map((s) => (
            <tr key={s.id}>
              <th scope="row">
                {s.name}
                <small>{s.description}</small>
              </th>
              <td>
                <NumberInput
                  min={0}
                  max={100}
                  value={s.score}
                  label={`${s.name}分值`}
                  onChange={(score) => onChange({ scoring: q.scoring.map((x) => (x.id === s.id ? { ...x, score } : x)) })}
                />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">合计</th>
            <td className={total === 100 ? undefined : 'warn'}>{total}{total !== 100 && '，要等于 100'}</td>
          </tr>
        </tfoot>
      </table>
      <div className="row">
        <label>
          及格分
          <NumberInput min={0} max={100} value={q.passScore} onChange={(passScore) => onChange({ passScore })} />
        </label>
        <label>
          考核时长（分钟）
          <NumberInput min={1} max={600} value={q.minutes} onChange={(minutes) => onChange({ minutes })} />
        </label>
      </div>
    </section>
  );
}
