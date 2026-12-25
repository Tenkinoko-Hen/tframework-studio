import type { DeviceView, LampState, Phase, Side, Snapshot, Terminal, TerminalRef } from '../kernel/index.ts';
import { COLOR, sourceColor } from '../station/colors.ts';
import { panelOf, type Widget } from '../station/panels.ts';
import { cabinetTitle, deviceName } from '../station/station.ts';
import { buttonKeys, soeText, viewText } from './text.ts';

/** 一面柜的正视图：柜门上的指示和手柄，或打开柜门后的端子。位置全部来自 panels.ts。 */

const PHASES: Phase[] = ['A', 'B', 'C'];
const TERMINALS: Terminal[] = ['A', 'B', 'C', 'N'];
const PHASE_COLOR: Record<Terminal, string> = { A: COLOR.phaseA, B: COLOR.phaseB, C: COLOR.phaseC, N: '#3f7fbf' };
const LAMP_COLOR = { red: COLOR.lampRed, green: COLOR.lampGreen, yellow: COLOR.lampYellow, white: COLOR.lampWhite };

export interface PlateProps {
  cabinet: string;
  inside: boolean;
  snapshot: Snapshot;
  /** 模拟母线颜色；undefined 是还没测过 */
  feeds: Record<string, Side | null | undefined>;
  selected: string | null;
  probes: { red: TerminalRef | null; black: TerminalRef | null };
  onPick(id: string): void;
  onTerminal(ref: TerminalRef): void;
  onHvPoint(id: string, phase: Phase): void;
  onTransfer(to: Side): void;
}

export function Plate(props: PlateProps) {
  const panel = panelOf(props.cabinet);
  if (!panel) return null;
  const { inside, snapshot, feeds } = props;
  const widgets = inside ? panel.inside : panel.door;
  return (
    <svg className="plate-svg" viewBox="0 0 600 900" role="group" aria-label={`${cabinetTitle(props.cabinet)}${inside ? '，柜内' : '，柜门'}`}>
      <rect className="plate-body" x="4" y="4" width="592" height="892" rx="6" data-inside={inside || undefined} />
      {[[24, 24], [576, 24], [24, 876], [576, 876]].map(([x, y]) => (
        <g key={`${x}${y}`} className="screw" transform={`translate(${x} ${y})`}>
          <circle r="7" />
          <path d="M-4 -4L4 4" />
        </g>
      ))}
      {!inside &&
        panel.mimic.map((m, i) => {
          const side = feeds[m.net];
          return (
            <polyline
              key={i}
              className="mimic"
              points={m.points.map((p) => p.join()).join(' ')}
              stroke={side === undefined ? COLOR.unknown : sourceColor(side)}
              strokeDasharray={side === undefined ? '3 9' : side === 'II' ? '22 6' : undefined}
            />
          );
        })}
      {widgets.map((w) => (
        <g key={w.id} transform={`translate(${w.x} ${w.y})`}>
          <Drawn widget={w} view={snapshot.devices[w.id]} {...props} />
        </g>
      ))}
    </svg>
  );
}

function Drawn({ widget: w, view, ...p }: PlateProps & { widget: Widget; view: DeviceView | undefined }) {
  const pick = {
    className: 'widget',
    'data-selected': p.selected === w.id || undefined,
    'aria-label': [deviceName(w.id), viewText(view)].filter(Boolean).join('，'),
    ...buttonKeys(() => p.onPick(w.id)),
  };
  switch (w.kind) {
    case 'lamp':
      return (
        <g {...pick}>
          <rect className="hit" x="-72" y="-50" width="144" height="128" />
          <circle className="bezel" r="38" />
          <Glow state={view?.lamp ?? 'off'} color={LAMP_COLOR[w.color]} r={27} />
          <Name y={68} text={w.label} />
        </g>
      );
    case 'vpis':
      return (
        <g {...pick}>
          <rect className="module" x="-130" y="-56" width="260" height="112" rx="6" />
          {PHASES.map((phase, i) => (
            <g key={phase} transform={`translate(${(i - 1) * 78} -10)`}>
              <circle className="bezel" r="25" />
              <Glow state={view?.lamps?.[i] ?? 'off'} color={COLOR.lampRed} r={17} />
              <text className="tiny" y="50">{phase}</text>
            </g>
          ))}
          <Name y={90} text={w.label} />
        </g>
      );
    case 'meter':
    case 'temp':
      return (
        <g {...pick}>
          <rect className="module" x="-124" y="-72" width="248" height="144" rx="6" />
          <rect className="screen" x="-104" y="-54" width="208" height="76" rx="3" />
          <text className="digits" x="66" y="6">{view?.reading?.value ?? '—'}</text>
          <text className="unit" x="74" y="6">{view?.reading?.unit}</text>
          <text className="tiny" y="54">{view?.reading?.channel ?? '绕组'}</text>
          <Name y={104} text={w.label} />
        </g>
      );
    case 'rotary':
    case 'earth': {
      const closed = view?.position === 'closed';
      return (
        <g {...pick}>
          <circle className="module" r="58" />
          <g className="handle" style={{ rotate: closed ? '0deg' : '90deg' }}>
            <rect x="-11" y="-50" width="22" height="100" rx="5" data-earth={w.kind === 'earth' || undefined} />
          </g>
          <Position closed={closed} y={-86} />
          <Name y={96} text={w.label} />
        </g>
      );
    }
    case 'breaker': {
      const closed = view?.position === 'closed';
      return (
        <g {...pick}>
          <rect className="breaker" x="-70" y="-92" width="140" height="180" rx="6" />
          <rect className="slot" x="-24" y="-54" width="48" height="104" rx="4" />
          <rect className="toggle" x="-30" y="-20" width="60" height="38" rx="4" style={{ translate: closed ? '0 -30px' : '0 32px' }} />
          <text className="onoff" x="50" y="-34">合</text>
          <text className="onoff" x="50" y="44">分</text>
          <Name y={122} text={w.label} />
        </g>
      );
    }
    case 'flag':
      return (
        <g {...pick}>
          <rect className="module" x="-58" y="-42" width="116" height="84" rx="4" />
          <rect x="-40" y="-26" width="80" height="52" fill={view?.flag ? COLOR.lampRed : '#f3f3ee'} stroke="#17201d" strokeWidth="2" />
          {view?.flag && <path d="M-14 -14L14 14M14 -14L-14 14" stroke="#fff" strokeWidth="6" />}
          <Name y={74} text={w.label} />
        </g>
      );
    case 'fusebay': {
      const open = p.snapshot.doors[p.cabinet];
      return (
        <g {...pick}>
          <rect className="module" x="-110" y="-70" width="220" height="140" rx="4" />
          {open ? (
            PHASES.map((phase, i) => {
              return (
                <g key={phase} transform={`translate(${(i - 1) * 62} 0)`}>
                  <rect x="-15" y="-46" width="30" height="80" rx="4" fill="#efe9dc" stroke="#17201d" strokeWidth="2" />
                  <path d="M-15 -34H15M-15 22H15" stroke="#17201d" strokeWidth="2" />
                  {view?.blown?.[i] && <path d="M-9 -20L9 8M9 -20L-9 8" stroke={COLOR.lampRed} strokeWidth="5" />}
                  <text className="tiny" y="60">{phase}</text>
                </g>
              );
            })
          ) : (
            <>
              <rect x="-96" y="-56" width="192" height="112" rx="3" fill="none" stroke="#17201d" strokeWidth="2" />
              <rect x="66" y="-16" width="12" height="32" rx="3" fill="#17201d" />
              <text className="tiny" y="8">熔断器室</text>
            </>
          )}
          <Name y={104} text={w.label} />
        </g>
      );
    }
    case 'transformer':
      return (
        <g {...pick}>
          <path className="core" d="M-170 -150H170V-118H-170ZM-170 128H170V160H-170Z" />
          {[-112, 0, 112].map((x) => (
            <g key={x} transform={`translate(${x} 5)`}>
              <rect className="coil" x="-46" y="-118" width="92" height="236" rx="14" />
              <path className="coil-lines" d={[-88, -58, -28, 2, 32, 62, 92].map((y) => `M-46 ${y}H46`).join('')} />
            </g>
          ))}
          <rect className="mesh" x="-210" y="-200" width="420" height="400" />
          <Name y={236} text={`${w.label}，Dyn11`} />
        </g>
      );
    case 'knob': {
      const at = { 'auto-hold': -50, 'auto-return': 0, manual: 50 }[view?.mode ?? 'auto-return'];
      return (
        <g {...pick}>
          <rect className="hit" x="-120" y="-92" width="240" height="180" />
          <text className="tiny" x="-72" y="-38">不自复</text>
          <text className="tiny" y="-62">自复</text>
          <text className="tiny" x="70" y="-38">手动</text>
          <circle className="module" r="44" />
          <g className="handle" style={{ rotate: `${at}deg` }}>
            <rect x="-9" y="-40" width="18" height="64" rx="5" />
          </g>
          <Name y={80} text={w.label} />
        </g>
      );
    }
    case 'transfer':
      return (
        <g>
          {(['I', 'II'] as const).map((side, i) => (
            <g key={side} className="widget" aria-label={`手动投到${side === 'I' ? '主用' : '备用'}`} transform={`translate(${i * 88 - 44} 0)`} {...buttonKeys(() => p.onTransfer(side))}>
              <circle className="module" r="37" />
              <circle r="26" fill="#eef0ee" stroke="#17201d" strokeWidth="2" />
              <text className="onoff" y="8">{side === 'I' ? '主' : '备'}</text>
            </g>
          ))}
          <Name y={80} text={w.label} />
          {p.selected === w.id && <rect x="-92" y="-48" width="184" height="96" rx="6" fill="none" style={frame(true)} />}
        </g>
      );
    case 'hvpoint':
      return (
        <g>
          <rect className="module" x="-126" y="-50" width="252" height="100" rx="6" style={frame(p.selected === w.id)} />
          {PHASES.map((phase, i) => (
            <g key={phase} className="widget" aria-label={`${deviceName(w.id)} ${phase} 相`} transform={`translate(${(i - 1) * 78} -4)`} {...buttonKeys(() => p.onHvPoint(w.id, phase))}>
              <rect className="hit" x="-38" y="-44" width="76" height="92" />
              <circle r="24" fill="#23312c" stroke={PHASE_COLOR[phase]} strokeWidth="6" />
              <text className="socket" y="8">{phase}</text>
            </g>
          ))}
          <Name y={82} text={w.label} />
        </g>
      );
    case 'terminals':
      return (
        <g>
          <rect className="terminal-block" x="-128" y="-46" width="256" height="92" rx="4" style={frame(p.selected === w.id)} />
          {TERMINALS.map((t, i) => {
            const on = (['red', 'black'] as const).filter((c) => p.probes[c]?.pointId === w.id && p.probes[c]?.terminal === t);
            return (
              <g
                key={t}
                className="widget"
                aria-label={`${deviceName(w.id)} ${t}${on.length ? `，${on.map((c) => (c === 'red' ? '红表笔' : '黑表笔')).join('和')}在这里` : ''}`}
                transform={`translate(${i * 62 - 93} 0)`}
                {...buttonKeys(() => p.onTerminal({ pointId: w.id, terminal: t }))}
              >
                <rect className="hit" x="-31" y="-52" width="62" height="104" />
                <rect x="-24" y="-38" width="48" height="76" rx="3" fill="#f6f6f0" stroke="#17201d" strokeWidth="1.5" />
                <rect x="-24" y="-38" width="48" height="10" fill={PHASE_COLOR[t]} />
                <circle r="13" cy="-4" fill="#b9bfba" stroke="#17201d" strokeWidth="1.5" />
                <path d="M-8 -4H8" stroke="#17201d" strokeWidth="2.5" />
                <text className="tiny" y="31">{t}</text>
                {on.map((c) => (
                  <g key={c} className="probe" data-lead={c}>
                    <path d={`M0 -4C0 90 ${c === 'red' ? 30 : -30} 120 ${c === 'red' ? 40 : -40} 190`} />
                    <circle cy="-4" r="10" />
                  </g>
                ))}
              </g>
            );
          })}
          <Name y={78} text={w.label} />
        </g>
      );
    case 'minifuse':
      return (
        <g {...pick}>
          <rect className="hit" x="-110" y="-40" width="220" height="100" />
          {[-52, 0, 52].map((x) => (
            <g key={x} transform={`translate(${x} 0)`}>
              <rect x="-18" y="-34" width="36" height="62" rx="4" fill="#f6f6f0" stroke="#17201d" strokeWidth="2" />
              <rect x="-9" y="-20" width="18" height="34" rx="3" fill="#cfd4d0" stroke="#17201d" strokeWidth="1.5" />
            </g>
          ))}
          <Name y={62} text={w.label} />
        </g>
      );
    case 'soe':
      return (
        <g {...pick}>
          <rect className="module" x="-264" y="-190" width="528" height="380" rx="6" />
          <rect className="screen" x="-246" y="-172" width="492" height="344" rx="3" />
          {p.snapshot.soe.slice(-9).map((e, i) => (
            <text key={i} className="log" x="-230" y={-134 + i * 36}>
              {e.clock}　{soeText(e).replace(/^(一级|综合)贯通 /, (m) => (m.startsWith('一') ? '一贯 ' : '综贯 '))}
            </text>
          ))}
          {!p.snapshot.soe.length && <text className="log" x="-230" y="-134">没有事件</text>}
          <Name y={222} text={w.label} />
        </g>
      );
    case 'phone':
      return (
        <g {...pick}>
          <rect className="module" x="-110" y="-40" width="220" height="80" rx="40" />
          <path d="M-66 14c-8-22 4-34 18-34M-40 -20l10 12M-66 14l12-8" stroke="#17201d" strokeWidth="6" strokeLinecap="round" fill="none" />
          <text className="onoff" x="26" y="9">问线路</text>
          <Name y={72} text={w.label.replace('问调度：', '')} />
        </g>
      );
  }
}

function Glow({ state, color, r }: { state: LampState; color: string; r: number }) {
  return (
    <>
      <circle r={r} fill={COLOR.lampOff} />
      <circle className="glow" data-state={state} r={r} fill={color} />
      <path className="glint" d={`M${-r * 0.5} ${-r * 0.35}A${r * 0.62} ${r * 0.62} 0 0 1 0 ${-r * 0.62}`} />
      {state === 'blink' && <text className="tiny" x={r + 27} y="8">闪</text>}
    </>
  );
}

/** 端子排这类整组不是按钮，选中时自己描一圈 */
const frame = (on: boolean) => (on ? { stroke: 'var(--ink)', strokeWidth: 5 } : undefined);

const Name = ({ y, text }: { y: number; text: string }) => <text className="name" y={y}>{text}</text>;

function Position({ closed, y }: { closed: boolean; y: number }) {
  return (
    <g transform={`translate(0 ${y})`}>
      <rect x="-24" y="-20" width="48" height="36" rx="3" fill={closed ? COLOR.lampRed : '#14804a'} />
      <text className="plate-word" y="7">{closed ? '合' : '分'}</text>
    </g>
  );
}
