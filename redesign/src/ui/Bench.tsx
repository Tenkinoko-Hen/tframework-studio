import { useEffect, useState } from 'react';
import type { AtsMode, KernelAction, MeterChannel, Side, Snapshot, TerminalRef } from '../kernel/index.ts';
import { FAULTS } from '../station/faults.ts';
import { panelOf } from '../station/panels.ts';
import { cabinetTitle, component, deviceName } from '../station/station.ts';
import { Plate } from './Plate.tsx';
import { Segmented } from './parts.tsx';
import { MODE, noViewText, soeText, testLabel, viewText } from './text.ts';

export type Perform = (action: KernelAction) => boolean;
type Tool = 'hand' | 'meter' | 'detector';
type Probes = { red: TerminalRef | null; black: TerminalRef | null };

interface BenchProps {
  cabinet: string;
  snapshot: Snapshot;
  feeds: Record<string, Side | null | undefined>;
  selected: string | null;
  teacher: boolean;
  onSelect(id: string): void;
  perform: Perform;
  say(text: string): void;
}

const HAND_HINT = '点一处指示，就记下一条证据。';
const LIFTED: Probes = { red: null, black: null };

/** 选中的那面柜：看、量、操作都在这里 */
export function Bench({ cabinet, snapshot, feeds, selected, teacher, onSelect, perform, say }: BenchProps) {
  const [tool, setTool] = useState<Tool>('hand');
  const [holding, setHolding] = useState<'red' | 'black'>('red');
  const [placed, setPlaced] = useState<Probes>(LIFTED);
  const [touched, setTouched] = useState('');
  const [reported, setReported] = useState<readonly Side[]>([]);
  const [openInside, setOpenInside] = useState('');
  const panel = panelOf(cabinet)!;
  const inside = openInside === cabinet && panel.inside.length > 0;
  const probes = inside && [placed.red, placed.black].every((r) => !r || component(r.pointId)?.cabinet === cabinet) ? placed : LIFTED;
  const { red, black } = probes;
  const locked = snapshot.phase === 'submitted';

  // 离开柜内就收表笔、放下万用表：不然回来时会自己再量一遍，记录里凭空多一条；带着表走到高压柜，手一点就是违规
  const reach = inside ? cabinet : '';
  useEffect(() => {
    if (!reach) return;
    return () => {
      setPlaced(LIFTED);
      setHolding('red');
      setTool((t) => (t === 'meter' ? 'hand' : t));
    };
  }, [reach]);
  // 先关上旧柜，再看选中的设备在门上还是柜内：从记录或回路图点过来时，东西要直接看得见
  useEffect(() => () => setOpenInside(''), [cabinet]);
  useEffect(() => {
    if (panel.inside.some((w) => w.id === selected)) setOpenInside(cabinet);
    else if (panel.door.some((w) => w.id === selected)) setOpenInside('');
  }, [cabinet, selected]);

  // 表笔搭着的时候，读数跟着现场变：每次开关动作、双切切换都会多一条事件记录
  const changes = snapshot.soe.length;
  const contact = red && black ? `${red.pointId}.${red.terminal}~${black.pointId}.${black.terminal}` : '';
  useEffect(() => {
    if (red && black && !locked) perform({ type: 'probe', red, black });
  }, [contact, changes]);

  const place = (ref: TerminalRef) => {
    if (teacher) return onSelect(ref.pointId);
    if (locked) return say('已经交卷，不能再量了。');
    if (tool === 'detector') return void perform({ type: 'hvTest', pointId: ref.pointId, phase: 'A' });
    setTool('meter');
    const next: Probes = { red, black, [holding]: ref };
    // 黑表笔默认夹在同一组端子的 N 上，红表笔换组时跟着走
    if (holding === 'red' && (!black || (black.terminal === 'N' && black.pointId !== ref.pointId))) {
      next.black = { pointId: ref.pointId, terminal: 'N' };
    }
    if (next.red?.pointId === next.black?.pointId && next.red?.terminal === next.black?.terminal) {
      say('两支表笔碰在同一个端子上。换一个端子，或先拿起另一支表笔。');
      return;
    }
    setPlaced(next);
  };

  const pick = (id: string) => {
    onSelect(id);
    if (!teacher && !locked && snapshot.devices[id]) perform({ type: 'look', deviceId: id });
  };

  const hvDoor = snapshot.doors[cabinet];
  return (
    <div className="bench" data-teacher={teacher || undefined}>
      <div className="plate">
        <div className="plate-head">
          <h2>{cabinetTitle(cabinet)}</h2>
          {panel.inside.length > 0 && (
            <Segmented
              label="看柜门还是柜内"
              value={inside ? 'in' : 'out'}
              options={[['out', '柜门'], ['in', '柜内']]}
              onChange={(v) => setOpenInside(v === 'in' ? cabinet : '')}
            />
          )}
          {hvDoor !== undefined && !teacher && (
            <button type="button" className="small" disabled={locked} onClick={() => perform({ type: 'door', cabinetId: cabinet, open: !hvDoor })}>
              {hvDoor ? '关柜门' : '开柜门'}
            </button>
          )}
        </div>
        <Plate
          cabinet={cabinet}
          inside={inside}
          snapshot={snapshot}
          feeds={feeds}
          selected={selected}
          probes={probes}
          onPick={pick}
          onTerminal={place}
          onHvPoint={(id, phase) => {
            if (teacher) onSelect(id);
            else if (tool === 'detector') {
              if (perform({ type: 'hvTest', pointId: id, phase })) setTouched(`hv:${id}:${phase}`);
            }
            else if (tool === 'meter') perform({ type: 'probe', red: { pointId: id, terminal: phase }, black: { pointId: id, terminal: 'N' } });
            else say('这里是 10 kV 测点，先拿验电器。');
          }}
          onTransfer={(to) => (teacher ? onSelect('ATS') : perform({ type: 'atsTransfer', to }))}
        />
      </div>
      {!teacher && locked && <div className="tools"><p className="hint">已经交卷。可以换柜子回看，不再记录。</p></div>}
      {!teacher && !locked && (
        <div className="tools">
          <Segmented<Tool> label="手里拿什么" value={tool} options={[['hand', '看'], ['meter', '万用表'], ['detector', '验电器']]} onChange={setTool} />
          {tool === 'meter' && <Multimeter probes={probes} holding={holding} onHold={setHolding} snapshot={snapshot} insideOpen={inside} hasInside={panel.inside.length > 0} />}
          {tool === 'detector' && <Detector snapshot={snapshot} perform={perform} cabinet={cabinet} touched={touched} />}
          {tool === 'hand' && <p className="hint">{HAND_HINT}</p>}
          <Actions cabinet={cabinet} selected={selected} snapshot={snapshot} perform={perform} reported={reported} onReported={(side) => setReported([...reported, side])} />
        </div>
      )}
    </div>
  );
}

const probeTest = (red: TerminalRef, black: TerminalRef) =>
  red.pointId === black.pointId
    ? `probe:${red.pointId}:${red.terminal}-${black.terminal}`
    : `probe:${red.pointId}.${red.terminal}~${black.pointId}.${black.terminal}`;

function Multimeter({ probes: { red, black }, holding, onHold, snapshot, insideOpen, hasInside }: {
  probes: Probes; holding: 'red' | 'black'; onHold(p: 'red' | 'black'): void; snapshot: Snapshot; insideOpen: boolean; hasInside: boolean;
}) {
  const id = red && black ? probeTest(red, black) : '';
  const value = id ? snapshot.evidence.findLast((e) => e.testId === id)?.value.replace(' V', '') : undefined;
  // 和端子排上印的字一致，学员好对照
  const where = (ref: TerminalRef | null) => {
    const block = ref && panelOf(component(ref.pointId)!.cabinet)?.inside.find((w) => w.id === ref.pointId);
    return block ? `${block.label.replace(/（.*）/, '')} ${ref.terminal}` : '未接';
  };
  return (
    <div className="meter">
      <output className="lcd" aria-live="polite">
        <span>{value ?? '----'}</span>
        <small>V～</small>
      </output>
      <div className="leads" role="group" aria-label="下一次点端子，移动哪支表笔">
        {(['red', 'black'] as const).map((c) => (
          <button key={c} type="button" data-lead={c} aria-pressed={holding === c} onClick={() => onHold(c)}>
            <b>{c === 'red' ? '红' : '黑'}</b>
            <span>{where(c === 'red' ? red : black)}</span>
          </button>
        ))}
      </div>
      <p className="hint">
        {!hasInside ? '这面柜没有低压端子。' : !insideOpen ? '先打开柜内，再点端子落表笔。' : '点端子移动选中的表笔。量线电压时，把黑表笔也移到相线上。'}
      </p>
    </div>
  );
}

function Detector({ snapshot, perform, cabinet, touched }: { snapshot: Snapshot; perform: Perform; cabinet: string; touched: string }) {
  const { gloves, detectorChecked } = snapshot.tools;
  const points = panelOf(cabinet)!.door.filter((w) => w.kind === 'hvpoint');
  // 结果没变时内核不重复记录，所以按“刚碰的是哪一相”去找，不能取最后一条
  const last = points.some((w) => touched.startsWith(`hv:${w.id}:`)) ? snapshot.evidence.findLast((e) => e.testId === touched) : undefined;
  return (
    <div className="detector">
      <label className="check">
        <input type="checkbox" checked={gloves} onChange={(e) => perform({ type: 'gloves', on: e.target.checked })} />
        戴绝缘手套
      </label>
      <button type="button" className="small" disabled={detectorChecked} onClick={() => perform({ type: 'detectorCheck' })}>
        {detectorChecked ? '自检正常' : '验电器自检'}
      </button>
      <output className="hint" aria-live="polite">{last ? `${testLabel(last.testId)}：${last.value}` : points.length ? '点验电点的 A、B、C，逐相验。' : '这面柜没有 10 kV 验电点，变出柜上有。'}</output>
    </div>
  );
}

const REPAIR: Record<string, string> = { protection: '更换', transformer: '检修', switch: '检修', ats: '检修', control: '检修' };

function Actions({ cabinet, selected, snapshot, perform, reported, onReported }: {
  cabinet: string; selected: string | null; snapshot: Snapshot; perform: Perform; reported: readonly Side[]; onReported(side: Side): void;
}) {
  const id = selected && component(selected)?.cabinet === cabinet ? selected : null;
  const view = id ? snapshot.devices[id] : undefined;
  if (snapshot.phase === 'submitted') return null;
  const concluded = snapshot.phase === 'concluded';
  const repairs = concluded ? Object.keys(FAULTS).filter((d) => component(d)?.cabinet === cabinet && FAULTS[d]!.some((f) => f.remedy === 'repair')) : [];
  const line = id === 'TEL_I' ? 'I' : id === 'TEL_II' ? 'II' : null;
  const lookAgain = () => perform({ type: 'look', deviceId: id! });
  const blind = id && !view ? noViewText(id) : '';
  return (
    <>
      {id && blind && (
        <section className="device" aria-label="选中的设备">
          <h3>{deviceName(id)}</h3>
          <p>{blind}</p>
        </section>
      )}
      {id && view && (
        <section className="device" aria-label="选中的设备">
          <h3>{deviceName(id)}</h3>
          <p>{view.inspect === null ? '柜门关着，看不到里面。' : id === 'SOE' ? '' : viewText(view)}</p>
          {id === 'SOE' && (
            <ol className="soe">
              {snapshot.soe.map((e, i) => (
                <li key={i}><time>{e.clock}</time> {soeText(e)}</li>
              ))}
            </ol>
          )}
          {view.position && (
            <button type="button" onClick={() => perform({ type: 'operate', deviceId: id, to: view.position === 'closed' ? 'open' : 'close' })}>
              {view.position === 'closed' ? '分闸' : '合闸'}
            </button>
          )}
          {view.reading?.channel && (
            <Segmented
              label="电压表换挡"
              value={view.reading.channel}
              options={(['Uab', 'Ubc', 'Uca'] as MeterChannel[]).map((c) => [c, c])}
              onChange={(channel) => {
                if (perform({ type: 'meterSelect', deviceId: id, channel })) lookAgain();
              }}
            />
          )}
          {view.mode && (
            <Segmented
              label="双切工作方式"
              value={view.mode}
              options={(['auto-hold', 'auto-return', 'manual'] as AtsMode[]).map((m) => [m, MODE[m]])}
              onChange={(mode) => {
                if (perform({ type: 'atsMode', mode })) lookAgain();
              }}
            />
          )}
          {line && concluded && (reported.includes(line) ? (
            <p>已上报调度。</p>
          ) : (
            <button type="button" onClick={() => perform({ type: 'report', side: line }) && onReported(line)}>上报这条线路异常</button>
          ))}
        </section>
      )}
      {repairs.length > 0 && (
        <section className="device" aria-label="处置">
          <h3>处置</h3>
          <div className="row">
            {repairs.map((d) => (
              <button key={d} type="button" onClick={() => perform({ type: 'repair', deviceId: d })}>
                {REPAIR[component(d)!.category]}{component(d)!.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
