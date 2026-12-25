import type {
  AtsMode, DeviceView, KernelAction, LampState, MeterChannel, OverrideRow, Params, RuleRow, Side, SoeEntry,
  SwitchPosition, Triple,
} from '../contract.ts';
import { lineVoltage, NOMINAL_LN, phaseIndex, phaseVoltage, solve, type Conductor, type Graph, type PlantState, type Solution } from './network.ts';

const HV_LN = 10_000 / Math.sqrt(3);
/**
 * 带电显示和验电器的动作门限，占正常相电压的比例。
 * IEC 62271-206 对 10 kV 系统的要求是对地 4.5 kV 以上必须亮、1 kV 以下不得亮，中间不作规定。
 * 断相后串回来的约 2.9 kV 正好落在中间，实物可能亮也可能不亮。这里取“会亮”，是演示假设：
 * 公开案例里有过三相都验出有电、因此误判的情况。
 */
export const VPIS_ON = 0.45;
const ATS_ACTION_MS = 200;
/** 从故障发生到学员到场 */
const ARRIVAL_GAP_MS = 25 * 60_000;
/** 历史上的一次短时停电，用来解释“为什么曾经切到备用” */
const PAST_DIP_MS = 8000;

const CHANNEL: Record<MeterChannel, 0 | 1 | 2> = { Uab: 0, Ubc: 1, Uca: 2 };

export interface Refusal {
  code: string;
  message: string;
  violation: boolean;
}

interface AtsState {
  position: Side | 'O';
  mode: AtsMode;
  alarm: boolean;
  jammed: boolean;
  okI: boolean;
  okII: boolean;
  timer: { kind: 'transfer' | 'return'; to: Side; remaining: number; total: number } | null;
}

export interface AtsSettings {
  sense: '3ph' | 'A';
  uvPct: number;
  ovPct: number;
  transferMs: number;
  returnMs: number;
}

/** 恢复门限比失压门限高一截，避免在门限附近来回切换 */
const RETURN_MARGIN_PCT = 5;

const num = (p: Params, key: string, fallback: number) => Number(p[key] ?? fallback);

/**
 * 一座站在某一组故障下的完整运行状态。
 * 学员看到的是其中一座；判断“哪些原因还说得通”时，
 * 会让每个可能的原因各跑一座，对同样的操作比较观察结果。
 */
export class Plant {
  readonly graph: Graph;
  readonly settings: AtsSettings;
  private state: PlantState;
  private solution!: Solution;
  private tripped = new Set<string>();
  private channels: Record<string, MeterChannel> = {};
  readonly doors: Record<string, boolean> = {};
  readonly ats: AtsState;
  readonly soe: Omit<SoeEntry, 'clock'>[] = [];
  readonly reported = new Set<Side>();
  timeMs = 0;
  private readonly interlocks: RuleRow[];
  private readonly ready: RuleRow | undefined;

  constructor(graph: Graph, overrides: OverrideRow[]) {
    this.graph = graph;
    const rules = graph.station.rules;
    this.interlocks = rules.filter((r) => r.gateType === 'INTERLOCK');
    this.ready = rules.find((r) => r.gateType === 'AND');
    const priority = rules.find((r) => r.gateType === 'PRIORITY');
    const set = Object.assign({}, priority?.params, ...overrides.filter((o) => o.faultCode === 'set' && o.targetId === 'ATS').map((o) => o.params)) as Params;
    this.settings = {
      sense: set.sense === 'A' ? 'A' : '3ph',
      uvPct: num(set, 'uvPct', 85),
      ovPct: num(set, 'ovPct', 110),
      transferMs: num(set, 'transferMs', 5000),
      returnMs: num(set, 'returnMs', 30000),
    };

    const closed: Record<string, boolean> = {};
    const fuses: Record<string, Triple<boolean>> = {};
    for (const c of graph.station.components) {
      if (c.category === 'switch') closed[c.id] = !c.params.earth;
      if (c.category === 'protection') fuses[c.id] = [true, true, true];
    }
    for (const r of this.interlocks) if (r.targetId.startsWith('door:')) this.doors[r.targetId.slice(5)] = false;
    this.state = { closed, fuses, ats: 'I', overrides: [] };
    this.ats = {
      position: 'I', mode: (set.mode as AtsMode) ?? 'auto-return', alarm: false, jammed: false, okI: true, okII: true, timer: null,
    };
    this.resolve();

    const faults = overrides.filter((o) => o.faultCode !== 'set');
    if (faults.some((o) => o.faultCode === 'jam_II' || o.faultCode === 'hold_II')) this.pastDip(faults);
    for (const o of faults) this.inject(o);
    this.resolve();
    this.skipTimers();
    this.timeMs += ARRIVAL_GAP_MS;
  }

  /* ---------- 故障注入 ---------- */

  private pastDip(faults: OverrideRow[]) {
    const line = this.graph.station.components.find((c) => c.category === 'power' && c.side === 'I');
    if (!line) return;
    if (faults.some((o) => o.faultCode === 'hold_II')) this.ats.mode = 'auto-hold';
    const dip: OverrideRow = { faultId: '', targetId: line.id, value: 0, faultCode: 'line_dead', paramNote: '', params: {} };
    this.state.overrides = [dip];
    this.resolve();
    this.tick(PAST_DIP_MS);
    this.state.overrides = [];
    this.resolve();
  }

  private inject(o: OverrideRow) {
    this.state.overrides.push(o);
    const c = this.graph.byId.get(o.targetId);
    if (!c) return;
    switch (o.faultCode) {
      case 'tripped':
        this.trip(c.id, '分闸');
        break;
      case 'blown': {
        const phases = String(o.params.phases ?? 'ABC');
        this.state.fuses[c.id] = [!phases.includes('A'), !phases.includes('B'), !phases.includes('C')];
        if (o.params.striker !== 'stuck' && c.params.trips) this.trip(String(c.params.trips), '分闸');
        break;
      }
      case 'sense_blown': {
        const f = this.state.fuses[c.id]!;
        f[phaseIndex(o.params.phase)] = false;
        break;
      }
      case 'overtemp':
        this.log(c.id, '超温报警');
        if (c.params.trips) this.trip(String(c.params.trips), '分闸');
        break;
      case 'jam_II':
      case 'jam_I':
        this.ats.jammed = true;
        break;
      case 'manual_II':
        this.ats.mode = 'manual';
        this.log('SA_ATS', '工作方式改为手动');
        this.moveAts('II');
        break;
      case 'aux_stuck':
        this.log('ATS', '备用侧合位');
        break;
      case 'offline':
        this.log('RTU', '与调度通信中断');
        break;
    }
  }

  private trip(id: string, text: string) {
    if (!this.state.closed[id]) return;
    this.state.closed[id] = false;
    this.tripped.add(id);
    this.log(id, text);
  }

  /* ---------- 时间与双切 ---------- */

  private log(deviceId: string, text: string) {
    this.soe.push({ atMs: this.timeMs, deviceId, text });
  }

  has(code: string, deviceId?: string): boolean {
    return this.state.overrides.some((o) => o.faultCode === code && (!deviceId || o.targetId === deviceId));
  }

  private judge(side: Side): boolean {
    const c = this.sampled(side);
    if (!c) return false;
    const wasOk = side === 'I' ? this.ats.okI : this.ats.okII;
    const floor = this.settings.uvPct + (wasOk ? 0 : RETURN_MARGIN_PCT);
    return this.watched(c).every((v) => v >= floor && v <= this.settings.ovPct);
  }

  /** 控制器看得到的那几相，占额定相电压的百分比 */
  private watched(c: Conductor): number[] {
    const pct = ([0, 1, 2] as const).map((p) => (phaseVoltage(c, p) / NOMINAL_LN) * 100);
    return this.settings.sense === 'A' ? [pct[0]!] : pct;
  }

  private sampled(side: Side): Conductor | undefined {
    const point = this.graph.station.rules.find((r) => r.gateType === 'PRIORITY')?.inputs[side === 'I' ? 0 : 1];
    return point ? this.solution.out[point] : undefined;
  }

  /** 重新求解，并让双切控制器按当前采样重新判断 */
  private resolve() {
    this.state.ats = this.ats.position;
    this.solution = solve(this.graph, this.state);
    const okI = this.judge('I');
    const okII = this.judge('II');
    if (okI !== this.ats.okI) this.log('L_I_OK', okI ? '主用电源恢复' : '主用电源失压');
    if (okII !== this.ats.okII) this.log('L_II_OK', okII ? '备用电源恢复' : '备用电源失压');
    this.ats.okI = okI;
    this.ats.okII = okII;
    this.schedule();
  }

  private schedule() {
    const a = this.ats;
    const wanted = this.wanted();
    if (!wanted) {
      a.timer = null;
      return;
    }
    if (a.timer?.to === wanted.to && a.timer.kind === wanted.kind) return;
    const total = (wanted.kind === 'return' ? this.settings.returnMs : this.settings.transferMs) + ATS_ACTION_MS;
    a.timer = { ...wanted, remaining: total, total };
  }

  private wanted(): { kind: 'transfer' | 'return'; to: Side } | null {
    const a = this.ats;
    if (a.mode === 'manual' || a.alarm) return null;
    if (a.position === 'I') return !a.okI && a.okII ? { kind: 'transfer', to: 'II' } : null;
    if (a.position === 'II') {
      if (!a.okII && a.okI) return { kind: 'transfer', to: 'I' };
      return a.okI && a.mode === 'auto-return' ? { kind: 'return', to: 'I' } : null;
    }
    return a.okI ? { kind: 'transfer', to: 'I' } : a.okII ? { kind: 'transfer', to: 'II' } : null;
  }

  private moveAts(to: Side) {
    if (this.ats.position === to) return;
    if (this.ats.jammed) {
      if (!this.ats.alarm) this.log('L_ATS_ALM', '切换失败');
      this.ats.alarm = true;
      return;
    }
    this.ats.position = to;
    this.log('ATS', to === 'I' ? '主用侧合位' : '备用侧合位');
  }

  tick(ms: number) {
    let left = ms;
    while (left > 0) {
      const t = this.ats.timer;
      if (!t || t.remaining > left) {
        if (t) t.remaining -= left;
        this.timeMs += left;
        return;
      }
      this.timeMs += t.remaining;
      left -= t.remaining;
      this.ats.timer = null;
      this.moveAts(t.to);
      this.resolve();
    }
  }

  skipTimers() {
    for (let guard = 0; this.ats.timer && guard < 8; guard++) this.tick(this.ats.timer.remaining);
  }

  /* ---------- 操作 ---------- */

  private truthy(token: string): boolean {
    const negate = token.startsWith('!');
    const id = negate ? token.slice(1) : token;
    const value = id.startsWith('door:') ? Boolean(this.doors[id.slice(5)]) : Boolean(this.state.closed[id]);
    return negate ? !value : value;
  }

  private interlocked(target: string): Refusal | null {
    for (const r of this.interlocks) {
      if (r.targetId !== target || r.inputs.every((i) => this.truthy(i))) continue;
      return { code: r.id, message: r.message, violation: Boolean(r.params.violation) };
    }
    return null;
  }

  operate(action: Extract<KernelAction, { type: 'operate' | 'door' | 'atsMode' | 'atsTransfer' | 'repair' | 'report' }>): Refusal | null {
    const no = (code: string, message: string): Refusal => ({ code, message, violation: false });
    switch (action.type) {
      case 'operate': {
        const c = this.graph.byId.get(action.deviceId);
        if (!c || c.category !== 'switch') return no('NOT_OPERABLE', '这台设备不能分合。');
        const blocked = this.interlocked(`${action.to}:${c.id}`);
        if (blocked) return blocked;
        const close = action.to === 'close';
        if (close === this.isClosed(c.id)) return null;
        if (close && c.params.fuse && this.strikerOut(String(c.params.fuse))) {
          return no('FUSE_STRIKER', '熔断指示牌翻出，撞针顶着脱扣机构，开关合不上。');
        }
        if (close && this.state.overrides.some((o) => o.faultCode === 'overtemp' && this.graph.byId.get(o.targetId)?.params.trips === c.id)) {
          return no('OVERTEMP_LATCH', '温控器的跳闸信号没有复归，开关合不上。先检查变压器。');
        }
        this.state.closed[c.id] = close;
        this.tripped.delete(c.id);
        if (close) this.state.overrides = this.state.overrides.filter((o) => !(o.targetId === c.id && o.faultCode === 'tripped'));
        this.log(c.id, close ? '合闸' : '分闸');
        break;
      }
      case 'door': {
        if (!(action.cabinetId in this.doors)) return no('NO_DOOR', '这面柜没有要开的门。');
        if (action.open) {
          const blocked = this.interlocked(`door:${action.cabinetId}`);
          if (blocked) return blocked;
        }
        this.doors[action.cabinetId] = action.open;
        return null;
      }
      case 'atsMode':
        if (this.ats.mode === action.mode) return null;
        this.ats.mode = action.mode;
        this.ats.timer = null;
        if (action.mode === 'auto-return') {
          this.state.overrides = this.state.overrides.filter((o) => o.faultCode !== 'hold_II' && o.faultCode !== 'manual_II');
        }
        this.log('SA_ATS', action.mode === 'manual' ? '工作方式改为手动' : action.mode === 'auto-hold' ? '工作方式改为自投不自复' : '工作方式改为自投自复');
        break;
      case 'atsTransfer':
        if (this.ats.mode !== 'manual') return no('ATS_NOT_MANUAL', '工作方式不在手动，按钮不起作用。');
        this.moveAts(action.to);
        break;
      case 'repair':
        return this.repair(action.deviceId);
      case 'report':
        this.reported.add(action.side);
        return null;
    }
    this.resolve();
    return null;
  }

  private repair(id: string): Refusal | null {
    const c = this.graph.byId.get(id);
    const no = (code: string, message: string): Refusal => ({ code, message, violation: false });
    if (!c) return no('UNKNOWN', '没有这台设备。');
    if (c.category === 'power') return no('NOT_LOCAL', '线路不归站内处理，应上报调度。');
    if (!['switch', 'protection', 'transformer', 'ats'].includes(c.category) && !(c.category === 'control' && !c.params.signal)) {
      return no('NOT_REPAIRABLE', '这里没有要检修的设备。');
    }
    if (c.category === 'protection' && c.zone === 'hv' && !this.doors[c.cabinet]) {
      return no('DOOR_CLOSED', '熔断器在变出柜里。先分负荷开关、合接地开关，再开柜门。');
    }
    // 分开主用总进线时双切已在备用侧，换保险不影响负载，没有理由带电换
    const feeding = this.graph.inputs.get(id)?.[0];
    if (c.category === 'protection' && c.zone === 'ats' && feeding && this.conductor(feeding).v.some((_, p) => phaseVoltage(this.conductor(feeding), p as 0 | 1 | 2) > 0)) {
      return no('ENERGIZED', '采样保险还带着电，不能更换。先分开这一侧的低压总进线断路器。');
    }
    if (c.category === 'switch' && this.state.closed[id]) return no('STILL_CLOSED', '断路器还在合位，不能检修。先分闸。');
    if (c.category === 'transformer' && this.state.closed[String(c.params.trips)]) {
      return no('ENERGIZED', '变出负荷开关还合着，不能检修变压器。先分闸。');
    }
    this.state.overrides = this.state.overrides.filter((o) => o.targetId !== id || o.faultCode === 'set');
    if (c.category === 'protection') this.state.fuses[id] = [true, true, true];
    if (c.category === 'ats') {
      this.ats.jammed = false;
      this.ats.alarm = false;
    }
    this.log(id, c.category === 'protection' ? '更换完毕' : '检修完毕');
    this.resolve();
    return null;
  }

  selectMeter(id: string, channel: MeterChannel) {
    this.channels[id] = channel;
  }

  /* ---------- 观察 ---------- */

  conductor(id: string): Conductor {
    return this.solution.out[id]!;
  }

  get overrides(): readonly OverrideRow[] {
    return this.state.overrides;
  }

  isClosed(id: string): boolean {
    return Boolean(this.state.closed[id]);
  }

  /** 合闸灯指示的位置。位置触点出错时与主触头不一致。 */
  get indicatedPosition(): Side | 'O' {
    return this.has('aux_stuck') ? 'II' : this.ats.position;
  }

  private strikerOut(fuse: string): boolean {
    return this.state.overrides.some((o) => o.targetId === fuse && o.faultCode === 'blown' && o.params.striker !== 'stuck');
  }

  private position(id: string): SwitchPosition {
    return this.state.closed[id] ? 'closed' : this.tripped.has(id) ? 'tripped' : 'open';
  }

  private signal(id: string, signal: string): DeviceView {
    const [kind, a, b] = signal.split(':');
    const lamp = (on: boolean): DeviceView => ({ id, lamp: on ? 'on' : 'off' });
    if (kind === 'striker') return { id, flag: this.strikerOut(a!) };
    if (kind === 'line') {
      return { id, inspect: this.has('line_dead', a) ? '线路停电' : this.has('line_phase_loss', a) ? '线路缺一相' : '线路正常' };
    }
    if (kind === 'temp') {
      const hot = this.has('overtemp', a);
      const live = phaseVoltage(this.conductor(a!), 0) > 0;
      return { id, reading: { value: hot ? 126 : live ? 52 : 34, unit: '℃' }, lamp: hot ? 'on' : 'off' };
    }
    if (kind === 'ats') {
      if (a === 'mode') return { id, mode: this.ats.mode };
      if (a === 'alarm') return lamp(this.ats.alarm);
      if (a === 'ok') {
        const c = this.sampled(b as Side);
        if (b === 'I' ? this.ats.okI : this.ats.okII) return lamp(true);
        return { id, lamp: c && this.watched(c).some((v) => v >= 10) ? 'blink' : 'off' };
      }
      return lamp(this.indicatedPosition === b);
    }
    if (kind === 'rtu') return a === 'online' ? lamp(!this.has('offline')) : { id, inspect: this.soeText() };
    return lamp(
      (this.ready?.inputs ?? []).every((i) => {
        const c = this.graph.byId.get(i)!;
        return c.category === 'control' ? !this.has('offline', i) : healthy(this.conductor(i));
      }),
    );
  }

  private soeText(): string {
    return this.soe.map((e) => `${e.deviceId} ${e.text}`).join('；') || '无事件';
  }

  view(id: string): DeviceView | null {
    const c = this.graph.byId.get(id);
    if (!c) return null;
    if (c.params.signal) return this.signal(id, String(c.params.signal));
    const cond = this.solution.out[id]!;
    switch (c.category) {
      case 'switch':
        return { id, position: this.position(id) };
      case 'lamp': {
        if (c.valueType === 'vpis') return { id, lamps: triple((p) => (phaseVoltage(cond, p) / HV_LN >= VPIS_ON ? 'on' : 'off')) };
        return { id, lamp: glow(phaseVoltage(cond, phaseIndex(c.params.phase)) / NOMINAL_LN) };
      }
      case 'meter': {
        const channel = this.channels[id] ?? 'Uab';
        return { id, reading: { value: Math.round(lineVoltage(cond, CHANNEL[channel])), unit: 'V', channel } };
      }
      case 'protection': {
        if (c.zone !== 'hv') return null;
        if (!this.doors[c.cabinet]) return { id, inspect: null };
        const blown = triple((p) => !this.state.fuses[id]![p]);
        const phases = (['A', 'B', 'C'] as const).filter((_, p) => blown[p]);
        return { id, inspect: phases.length ? `${phases.join('、')} 相熔断` : '三相完好', blown };
      }
      default:
        return null;
    }
  }

  loadState(id: string): 'ok' | 'low' | 'off' {
    const c = this.graph.byId.get(id)!;
    const cond = this.solution.out[id]!;
    const pct = [...String(c.params.phases ?? 'ABC')].map((p) => phaseVoltage(cond, phaseIndex(p)) / NOMINAL_LN);
    if (pct.every((v) => v < 0.1)) return 'off';
    return pct.every((v) => v >= 0.9 && v <= 1.1) ? 'ok' : 'low';
  }
}

const triple = <T>(f: (p: 0 | 1 | 2) => T): Triple<T> => [f(0), f(1), f(2)];
/** 低压运行灯的亮度跟着电压走，半压时明显变暗 */
const glow = (ratio: number): LampState => (ratio >= 0.8 ? 'on' : ratio >= 0.25 ? 'dim' : 'off');
export const healthy = (c: Conductor): boolean => ([0, 1, 2] as const).every((p) => {
  const r = phaseVoltage(c, p) / NOMINAL_LN;
  return r >= 0.9 && r <= 1.1;
});
