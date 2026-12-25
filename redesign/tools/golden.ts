import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type {
  Assist, AtsMode, CreateSessionRequest, DispatchResult, KernelAction, MeterChannel, Phase, ScoreItem, SessionRole, Side, Snapshot, Terminal,
} from '../src/kernel/contract.ts';
import { createTsKernel } from '../src/kernel/ts/index.ts';
import { makeOverride } from '../src/station/faults.ts';
import { DEFAULT_SCORING, newQuestion, overridesOf, sessionRequest, type Question } from '../src/station/question.ts';

/**
 * 黄金用例。重新生成：node tools/golden.ts
 * 只在有意改变内核行为时重新生成，并逐行看过 diff；不要为了让测试变绿而生成。
 */
export interface GoldenCase {
  name: string;
  why: string;
  request: CreateSessionRequest;
  steps: GoldenStep[];
}

interface GoldenStep {
  /** 第 0 步为 null：会话刚建好，还没有动作 */
  action: KernelAction | null;
  result: DispatchResult | null;
  /** 第 0 步是完整快照，之后只写与上一步不同的部分，用 merge 还原 */
  snapshot: SnapshotDelta;
}

/** 按编号索引的三张表逐项增量，null 表示这一项没有了；其余字段变了就整个重写 */
const BY_ID = ['devices', 'doors', 'ink'] as const;
type ById = (typeof BY_ID)[number];
type SnapshotDelta = Partial<Omit<Snapshot, ById>> & { [K in ById]?: Record<string, Snapshot[K][string] | null> };

export const GOLDEN_DIR = new URL('../tests/golden/', import.meta.url);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isById = (key: string): key is ById => (BY_ID as readonly string[]).includes(key);

function delta(prev: Snapshot, next: Snapshot): SnapshotDelta {
  const changed = Object.entries(next).filter(([key, value]) => !same(value, prev[key as keyof Snapshot]));
  return Object.fromEntries(
    changed.map(([key, value]) => {
      if (!isById(key)) return [key, value];
      const before: Record<string, unknown> = prev[key];
      const after: Record<string, unknown> = next[key];
      const ids = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((id) => !same(before[id], after[id]));
      return [key, Object.fromEntries(ids.map((id) => [id, after[id] ?? null]))];
    }),
  );
}

export function merge(prev: Snapshot | null, change: SnapshotDelta): Snapshot {
  const next: Record<string, unknown> = { ...prev, ...change };
  for (const key of BY_ID) {
    const rows = Object.entries({ ...prev?.[key], ...change[key] });
    next[key] = Object.fromEntries(rows.filter(([, value]) => value !== null));
  }
  return next as unknown as Snapshot;
}

/* ---------- 动作的简写 ---------- */

const look = (deviceId: string): KernelAction => ({ type: 'look', deviceId });
const between = (pointId: string, red: Terminal, black: Terminal): KernelAction => ({
  type: 'probe', red: { pointId, terminal: red }, black: { pointId, terminal: black },
});
const three = (pointId: string) => (['A', 'B', 'C'] as const).map((p) => between(pointId, p, 'N'));
const meter = (deviceId: string, channel: MeterChannel): KernelAction[] => [{ type: 'meterSelect', deviceId, channel }, look(deviceId)];
const hvTest = (pointId: string, phase: Phase): KernelAction => ({ type: 'hvTest', pointId, phase });
const open = (deviceId: string): KernelAction => ({ type: 'operate', deviceId, to: 'open' });
const close = (deviceId: string): KernelAction => ({ type: 'operate', deviceId, to: 'close' });
const door = (cabinetId: string, isOpen: boolean): KernelAction => ({ type: 'door', cabinetId, open: isOpen });
const repair = (deviceId: string): KernelAction => ({ type: 'repair', deviceId });
const conclude = (causeId: string): KernelAction => ({ type: 'conclude', causeId });
const report = (side: Side): KernelAction => ({ type: 'report', side });
const tick = (ms: number): KernelAction => ({ type: 'tick', ms });
const skip: KernelAction = { type: 'skipTimers' };
const submit: KernelAction = { type: 'submit' };
const analyze: KernelAction = { type: 'analyze' };

const observe = (id: string, name: string, testId: string): ScoreItem => ({
  id, name, description: '', score: 5, required: false, kind: 'observe', wrongFeedback: `没有${name}。`, testId,
});

const isolate = [open('QF103'), close('ES103'), door('H3', true)];
const restore = [door('H3', false), open('ES103'), close('QF103')];

/* ---------- 用例 ---------- */

interface Script {
  file: string;
  name: string;
  why: string;
  question: Partial<Question>;
  role?: SessionRole;
  assist?: Assist;
  actions: KernelAction[];
}

const fuse = (phases: string, striker: 'trip' | 'stuck', id = 'FU103') => makeOverride(id, 'blown', { phases, striker });
const atsMode = (mode: AtsMode): KernelAction => ({ type: 'atsMode', mode });
const transfer = (to: Side): KernelAction => ({ type: 'atsTransfer', to });
const overrides = (patch: Partial<Question>) => overridesOf(newQuestion('Q', patch));

const SCRIPTS: Script[] = [
  {
    file: '01-normal',
    name: '三相正常基线',
    why: '先对上幅值、相序、变比和取整，再看故障。主用低压 231 V、备用 226 V，线电压 400 V 与 392 V。学习模式，快照里带真相。',
    question: {},
    assist: 'learn',
    actions: [
      look('L_I_OK'), look('L_II_OK'), look('L_I_ON'), look('READY'), look('TC1'),
      ...three('TP_T1'), ...three('TP_T2'), between('TP_BUS', 'A', 'N'), between('TP_BUS', 'A', 'B'),
      ...meter('M_TR', 'Ubc'), ...meter('M_TR2', 'Uca'), look('VP101'), tick(60_000), skip,
    ],
  },
  {
    file: '02-fu103-stuck',
    name: '高压熔断器 A 相熔断、没有联跳：从排查到复电满分',
    why: '主线题。低压一相正常两相减半，Uab 仍有 346 V 而 Uca 为 0；断相串回一半电压，带电显示和验电器都说有电。之后按闭锁顺序隔离、更换、复电，等满返回延时再交卷。',
    question: { fault: fuse('A', 'stuck') },
    actions: [
      look('L_I_OK'), look('L_II_ON'), ...three('TP_LV1'), ...three('TP_T1'),
      between('TP_T1', 'A', 'B'), between('TP_T1', 'C', 'A'), look('M_TR'), ...meter('M_TR', 'Uca'),
      { type: 'gloves', on: true }, { type: 'detectorCheck' }, hvTest('TP_HV', 'A'), look('VP103'), look('TEL_I'),
      conclude('FU103:blown'), ...isolate, look('FU103'), repair('FU103'), ...restore, tick(10_000), tick(25_000), submit,
    ],
  },
  {
    file: '03-fu103-trip',
    name: '同一处熔断，撞针正常联跳',
    why: '和上一题只差一个条件，现象完全不同：主用电源灯是灭不是闪，指示牌翻出，负荷开关在分位，熔断器没换好之前合不上。',
    question: { fault: fuse('A', 'trip') },
    actions: [
      look('L_I_OK'), look('VP103'), look('QF103'), look('FF103'), look('SOE'), close('QF103'),
      conclude('FU103:blown'), close('ES103'), door('H3', true), look('FU103'), repair('FU103'), ...restore, skip, submit,
    ],
  },
  {
    file: '04-sense-a',
    name: '双切只看 A 相，C 相熔断',
    why: '采样条件决定结果：A 相正常，双切不动，负载留在主用侧半压运行。老师会话，真相里能看到串回电压和负载状态。',
    question: { fault: fuse('C', 'stuck'), conditions: { sense: 'A' } },
    role: 'teacher',
    assist: 'learn',
    actions: [...three('TP_LV1'), ...three('TP_BUS'), look('L_I_OK'), look('L_NI1'), look('L_NI2'), look('READY'), tick(60_000)],
  },
  {
    file: '05-auto-hold',
    name: '自投不自复：改回自投自复才返回',
    why: '不是故障。主用恢复多久都不返回；改工作方式后走满 30 s 延时加 0.2 s 动作时间，差 200 ms 时还不能动。',
    question: { fault: makeOverride('ATS', 'hold_II') },
    actions: [
      look('L_I_OK'), look('L_II_ON'), look('SA_ATS'), tick(600_000), conclude('ATS:hold_II'),
      atsMode('auto-return'), tick(30_000), tick(200), submit,
    ],
  },
  {
    file: '06-sensing-fuse',
    name: '主用采样保险 A 相熔断',
    why: '电源没问题，控制器看错了。输入端子三相正常、采样端子缺一相，综合正常灯不灭；跨保险两端能量到 231 V。',
    question: { fault: makeOverride('FS1', 'sense_blown', { phase: 'A' }) },
    actions: [
      look('L_I_OK'), look('READY'), ...three('TP_LV1'), ...three('TP_FS1'),
      { type: 'probe', red: { pointId: 'TP_LV1', terminal: 'A' }, black: { pointId: 'TP_FS1', terminal: 'A' } },
      conclude('FS1:sense_blown'), open('Q401'), repair('FS1'), close('Q401'), skip, submit,
    ],
  },
  {
    file: '07-aux-contact',
    name: '双切位置触点错误',
    why: '合闸灯指着备用，母线却是主用的 231 V：指示可以错，测量不会。先误修了 RTU 再修双切，处置分减半。评分多两项指定观察，一项做过，一项没做。',
    question: {
      fault: makeOverride('ATS', 'aux_stuck'),
      scoring: [...DEFAULT_SCORING, observe('observe-lamp', '看备用合闸灯', 'look:L_II_ON'), observe('observe-soe', '看事件记录', 'look:SOE')],
    },
    actions: [
      look('L_II_ON'), look('L_I_ON'), look('L_I_OK'), look('SA_ATS'), ...three('TP_BUS'),
      conclude('ATS:aux_stuck'), repair('RTU'), look('L_II_ON'), repair('ATS'), look('L_II_ON'), submit,
    ],
  },
  {
    file: '08-backup-dead',
    name: '备用线路停电时主用熔断',
    why: '同一个故障，备用没有电就无处可切：双切停在主用侧，全站失电。备用停电是已知条件，不算答案；复电后立即有电，不走延时。',
    question: { fault: fuse('A', 'trip'), backupDead: true },
    actions: [
      look('L_II_OK'), look('L_I_ON'), look('L_NI2'), look('M_BUS'), look('FF103'), look('TEL_II'),
      conclude('FU103:blown'), close('ES103'), door('H3', true), repair('FU103'), ...restore, submit,
    ],
  },
  {
    file: '09-line-phase-loss',
    name: '线路缺一相：分开负荷开关，灯才灭',
    why: '变压器连着时，串回的一半电压沿高压侧一直铺到进线，三盏灯全亮；分开变出负荷开关后缺的那相熄灭。处置是上报，不是修。',
    question: { fault: makeOverride('HV_IN', 'line_phase_loss', { phase: 'A' }) },
    actions: [
      look('VP101'), look('HV_OUT'), look('L_I_OK'), open('QF103'), look('VP101'), look('TEL_I'),
      conclude('HV_IN:line_phase_loss'), repair('HV_IN'), report('I'), submit,
    ],
  },
  {
    file: '10-refusals',
    name: '闭锁、越规和各种拒绝',
    why: '每一种拒绝都有固定的 code，被拒绝的动作不改变设备。violation 为真才记违规，每次扣一半安全分：这里违规三次，安全分为 0。检修没坏的设备会成功，事件里不说对错。最后没有修好，处置没有分。',
    question: { fault: makeOverride('Q401', 'pole_open', { phase: 'B' }) },
    actions: [
      close('ES103'), door('H3', true), open('QF103'), close('ES103'), close('QF103'), door('H3', true), open('ES103'), ...restore,
      between('TP_HV', 'A', 'N'), hvTest('TP_HV', 'A'), { type: 'gloves', on: true }, hvTest('TP_HV', 'A'), { type: 'detectorCheck' }, hvTest('TP_HV', 'A'),
      hvTest('TP_T1', 'A'), hvTest('M_TR', 'A'),
      between('TP_T1', 'A', 'A'), between('M_TR', 'A', 'N'),
      { type: 'probe', red: { pointId: 'TP_T1', terminal: 'A' }, black: { pointId: 'TP_BUS', terminal: 'N' } },
      look('FU103'), transfer('II'), { type: 'operate', deviceId: 'T1', to: 'open' },
      repair('Q401'), conclude('NO_SUCH_CAUSE'), conclude('FU103:blown'),
      repair('Q401'), repair('T1'), repair('FU103'), repair('HV_IN'), repair('NO_SUCH_DEVICE'), repair('FS2'), open('Q402'), repair('FS2'), close('Q402'),
      look('TP_T1'), { type: 'meterSelect', deviceId: 'L_I_OK', channel: 'Uab' }, submit, look('L_I_OK'),
    ],
  },
  {
    file: '11-exam',
    name: '考核：交卷前不泄密',
    why: '交卷前 truth、suspects、report 都是 null，rulesOut 全空，公共母线不推断颜色，老师动作被拒；交卷那一步才一次给全。',
    question: { fault: fuse('B', 'stuck') },
    assist: 'exam',
    actions: [
      look('L_I_OK'), ...three('TP_LV1'), between('TP_BUS', 'A', 'N'), look('VP103'), analyze, { type: 'setOverrides', overrides: [] },
      conclude('Q401:pole_open'), submit,
    ],
  },
  {
    file: '12-teacher-analysis',
    name: '老师分析：现象相同的原因与关键证据',
    why: '改一个条件，关键证据就变。设了两处故障就没有单一答案，causeId 为空串，也不给关键证据。最后几次只看求解：缺两相按无电处理；两侧各缺一相时都不合格，双切不动；机构卡在备用侧又给定备用停电时，那次主用停电演在前面，所以双切仍停在备用侧；机构卡在主用侧时主用一停就全站失电；RTU 离线只灭综合正常灯和在线灯。',
    question: { fault: fuse('A', 'stuck') },
    role: 'teacher',
    assist: 'learn',
    actions: [
      analyze,
      { type: 'setOverrides', overrides: overrides({ fault: fuse('C', 'stuck'), conditions: { sense: 'A' } }) }, analyze,
      { type: 'setOverrides', overrides: [fuse('A', 'trip'), makeOverride('QF_NI2', 'tripped')] }, analyze,
      { type: 'setOverrides', overrides: [fuse('AB', 'stuck')] },
      { type: 'setOverrides', overrides: [fuse('A', 'stuck'), fuse('B', 'stuck', 'FU203')] },
      { type: 'setOverrides', overrides: overrides({ fault: makeOverride('ATS', 'jam_II'), backupDead: true }) },
      { type: 'setOverrides', overrides: [makeOverride('ATS', 'jam_I'), makeOverride('HV_IN', 'line_dead')] },
      { type: 'setOverrides', overrides: [makeOverride('RTU', 'offline')] }, look('SOE'),
    ],
  },
  {
    file: '13-jammed',
    name: '双切机构卡在备用侧',
    why: '返回失败后报警并闭锁自动投切，时间再久也不重试；检修复位后重新计时返回。',
    question: { fault: makeOverride('ATS', 'jam_II') },
    actions: [look('L_ATS_ALM'), look('L_I_OK'), look('SOE'), tick(120_000), conclude('ATS:jam_II'), repair('ATS'), tick(30_200), submit],
  },
  {
    file: '14-manual',
    name: '双切被手动投在备用侧',
    why: '手动方式下两路都正常也不自动返回，只认按钮；切回主用后还要把方式改回自投自复，才算恢复原来的供电方式。',
    question: { fault: makeOverride('ATS', 'manual_II') },
    actions: [
      look('SA_ATS'), look('L_I_OK'), look('SOE'), tick(60_000), conclude('ATS:manual_II'),
      transfer('I'), atsMode('auto-return'), submit,
    ],
  },
  {
    file: '15-overtemp',
    name: '变压器超温跳闸',
    why: '温控器联跳变出负荷开关，信号没有复归前合不上；检修之后才能复电。',
    question: { fault: makeOverride('T1', 'overtemp') },
    actions: [look('L_I_OK'), look('TC1'), look('FF103'), close('QF103'), conclude('T1:overtemp'), repair('T1'), close('QF103'), skip, submit],
  },
  {
    file: '16-ats-timers',
    name: '双切延时的边界',
    why: '没有故障，只看控制器：条件中途消失就清零；返回走到一半备用失电，改为投主用并从头计时；手动方式下主用失压也不动，只认按钮；改方式会清掉延时；两路都没电时留在原位。空卷交卷，各项反馈都说没有做。',
    question: {},
    actions: [
      open('Q401'), tick(3000), close('Q401'), open('Q401'), tick(3000), tick(2200),
      close('Q401'), tick(28_000), open('Q402'), tick(5000), tick(200), close('Q402'),
      atsMode('manual'), open('Q401'), tick(600_000), transfer('II'), transfer('II'), close('Q401'),
      atsMode('auto-return'), tick(1000), atsMode('auto-hold'), open('Q401'), open('Q402'), open('Q402'), submit,
    ],
  },
];

function record({ name, why, question, role = 'student', assist = 'practice', actions }: Script): GoldenCase {
  const kernel = createTsKernel();
  const request = sessionRequest(newQuestion('Q', question), role, assist);
  const id = kernel.createSession(request);
  let last = kernel.getSnapshot(id);
  const steps: GoldenStep[] = [{ action: null, result: null, snapshot: last }];
  for (const action of actions) {
    const result = kernel.dispatch(id, action);
    const next = kernel.getSnapshot(id);
    steps.push({ action, result, snapshot: delta(last, next) });
    last = next;
  }
  return { name, why, request, steps };
}

/** 短的写在一行，长的才展开：一台设备、一条证据各占一行，diff 看得懂，体积也小 */
function format(value: unknown, indent = ''): string {
  const flat = JSON.stringify(value);
  if (flat.length <= 160 || typeof value !== 'object' || value === null) return flat;
  const inner = `${indent} `;
  if (Array.isArray(value)) return `[\n${value.map((v) => inner + format(v, inner)).join(',\n')}\n${indent}]`;
  return `{\n${Object.entries(value).map(([k, v]) => `${inner}${JSON.stringify(k)}: ${format(v, inner)}`).join(',\n')}\n${indent}}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(GOLDEN_DIR, { recursive: true });
  for (const f of readdirSync(GOLDEN_DIR)) if (f.endsWith('.json')) rmSync(new URL(f, GOLDEN_DIR));
  let total = 0;
  for (const s of SCRIPTS) {
    const text = `${format(record(s))}\n`;
    writeFileSync(new URL(`${s.file}.json`, GOLDEN_DIR), text);
    total += Buffer.byteLength(text);
  }
  console.log(`${SCRIPTS.length} 个用例，共 ${Math.round(total / 1024)} KB`);
}
