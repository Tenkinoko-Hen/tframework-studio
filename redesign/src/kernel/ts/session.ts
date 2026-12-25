import type {
  Analysis, CreateSessionRequest, DeviceView, DispatchResult, Evidence, Ink, KernelAction, KernelEvent, NetInk,
  Report, Side, Snapshot, SuspectView, TerminalRef, Truth, Triple,
} from '../contract.ts';
import { analyze, causeOf, isGiven, sameSymptomWorlds, type World } from './diagnosis.ts';
import { buildGraph, NOMINAL_LN, phaseIndex, phaseVoltage, type Graph } from './network.ts';
import { buildTests, hvPresent, LAMP_TEXT, lookValue, probeVolts, terminalText, type TestDef } from './observe.ts';
import { healthy, Plant, type Refusal } from './plant.ts';

interface Recorded extends Omit<Evidence, 'rulesOut'> {
  /** 这条证据否定掉的世界（下标） */
  kills: Set<number>;
  /** 取证时事件记录有几条。中间多了，说明开关或双切动过，前面的读数不再代表现在 */
  moves: number;
}

const deny = (code: string, message: string, violation = false): Refusal => ({ code, message, violation });

export class Session {
  private readonly graph: Graph;
  private readonly tests: TestDef[];
  private readonly names: Map<string, string>;
  private plant: Plant;
  private worlds: World[] = [];
  private evidence: Recorded[] = [];
  private violations: { atMs: number; message: string }[] = [];
  private gloves = false;
  private detectorChecked = false;
  private conclusion = '';
  private wrongRepairs = new Set<string>();
  /** 真正的故障已经处理掉。之后的读数属于复核，不再用来排除原因 */
  private settled = false;
  private fixed = '';
  private report: Report | null = null;
  private analysis: Analysis | null = null;
  private arrivalMs = 0;
  private version = 1;
  private readonly arrivalClockMs: number;
  readonly id: string;
  private readonly request: CreateSessionRequest;

  constructor(id: string, request: CreateSessionRequest) {
    this.id = id;
    this.request = structuredClone(request);
    this.graph = buildGraph(request.station);
    this.names = new Map(request.station.components.map((c) => [c.id, c.name]));
    this.tests = buildTests(this.graph, (d) => this.names.get(d) ?? d);
    const [h = 0, m = 0] = request.arrivalClock.split(':').map(Number);
    this.arrivalClockMs = (h * 60 + m) * 60_000;
    this.plant = this.start();
  }

  private start(): Plant {
    const plant = new Plant(this.graph, this.request.overrides);
    this.evidence = [];
    this.violations = [];
    this.conclusion = '';
    this.wrongRepairs.clear();
    this.settled = false;
    this.fixed = '';
    this.arrivalMs = plant.timeMs;
    this.worlds = this.request.role === 'student' ? sameSymptomWorlds(this.graph, this.request.overrides, this.request.causes) : [];
    return plant;
  }

  private clock(atMs: number): string {
    const s = Math.floor((((this.arrivalClockMs + atMs - this.arrivalMs) % 86_400_000) + 86_400_000) % 86_400_000 / 1000);
    return [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
  }

  /* ---------- 动作 ---------- */

  dispatch(action: KernelAction): DispatchResult {
    const events: KernelEvent[] = [];
    const teacherOnly = action.type === 'setOverrides' || action.type === 'analyze';
    if (teacherOnly && this.request.role !== 'teacher') return this.result(deny('FORBIDDEN', '学员会话不能读取或修改题目。'), events);
    if (this.report && action.type !== 'tick' && action.type !== 'skipTimers') return this.result(deny('SUBMITTED', '已经交卷，成绩不再变化。'), events);

    checkValues(action);
    // 候选站里的延时走完，也会改变剩下的原因和母线的颜色
    const timing = this.plant.ats.timer !== null || this.worlds.some((w) => w.plant.ats.timer !== null);
    const before = this.plant.ats.position;
    const refusal = this.handle(action, events);
    if (this.plant.ats.position !== before) events.push({ type: 'ats', from: before, to: this.plant.ats.position });
    if (refusal?.violation) this.violations.push({ atMs: this.plant.timeMs, message: refusal.message });
    const quiet = (action.type === 'tick' && !timing) || action.type === 'analyze';
    if (!quiet) this.version++;
    return this.result(refusal, events);
  }

  private result(refusal: Refusal | null, events: KernelEvent[]): DispatchResult {
    return { ok: !refusal, version: this.version, refusal, events };
  }

  /** 学员的每个操作也同样发生在每个“可能的原因”里，之后的读数才能拿来比较 */
  private everywhere(run: (p: Plant) => void) {
    run(this.plant);
    for (const w of this.worlds) run(w.plant);
  }

  private handle(action: KernelAction, events: KernelEvent[]): Refusal | null {
    const plant = this.plant;
    switch (action.type) {
      case 'tick':
        this.everywhere((p) => p.tick(Math.max(0, Math.min(action.ms, 600_000))));
        return null;
      case 'skipTimers': {
        const from = plant.timeMs;
        plant.skipTimers();
        const spent = plant.timeMs - from;
        for (const w of this.worlds) w.plant.tick(spent);
        return null;
      }
      case 'look': {
        const value = lookValue(plant, action.deviceId);
        if (value === null) {
          const point = this.graph.byId.get(action.deviceId)?.category === 'testpoint';
          const shut = plant.view(action.deviceId)?.inspect === null;
          return deny('NOTHING_TO_SEE', point ? '端子上看不出有没有电，要用表量。' : shut ? '柜门关着，看不到里面。' : '这里没有指示可看。');
        }
        const channel = plant.view(action.deviceId)?.reading?.channel;
        const testId = `look:${action.deviceId}${channel ? `:${channel}` : ''}`;
        this.record(testId, action.deviceId, `${this.names.get(action.deviceId)}${channel ? ` ${channel}` : ''}`, value, (p) => lookValue(p, action.deviceId) ?? '', events);
        return null;
      }
      case 'meterSelect':
        if (!plant.view(action.deviceId)?.reading?.channel) return deny('NOT_A_METER', '这里没有可以换挡的电压表。');
        this.everywhere((p) => p.selectMeter(action.deviceId, action.channel));
        return null;
      case 'gloves':
        this.gloves = action.on;
        return null;
      case 'detectorCheck':
        this.detectorChecked = true;
        return null;
      case 'hvTest':
        return this.hvTest(action.pointId, action.phase, events);
      case 'probe':
        return this.probe(action.red, action.black, events);
      case 'operate':
      case 'door':
      case 'atsMode':
      case 'atsTransfer': {
        const refusal = plant.operate(action);
        if (refusal) return refusal;
        for (const w of this.worlds) w.plant.operate(action);
        if (action.type === 'operate') events.push({ type: 'position', deviceId: action.deviceId, position: plant.isClosed(action.deviceId) ? 'closed' : 'open' });
        return null;
      }
      case 'repair':
      case 'report': {
        if (this.request.role === 'student' && !this.conclusion) return deny('CONCLUDE_FIRST', '先下结论，再处置。');
        const id = action.type === 'repair' ? action.deviceId : '';
        // 工作方式不对靠操作恢复，把双切拆开检修并没有修到点子上
        const cured = plant.overrides.some((o) => o.targetId === id && !isGiven(o) && !['hold_II', 'manual_II'].includes(o.faultCode));
        const refusal = plant.operate(action);
        if (refusal) return refusal;
        if (action.type === 'report') {
          const line = this.request.causes.find((c) => c.id === this.answer());
          if (line?.remedy !== 'report' || this.graph.byId.get(line.deviceId)?.side !== action.side) this.wrongRepairs.add(`report:${action.side}`);
          return null;
        }
        if (cured) {
          this.settled = true;
          this.fixed = id;
        } else if (id !== this.fixed) {
          this.wrongRepairs.add(id);
          // 换错了可以接着查：在“故障就是它”的那座站里，这一换已经修好了，之后的读数自然会把它排除
          for (const w of this.worlds) w.plant.operate(action);
        }
        events.push({ type: 'repaired', deviceId: id });
        return null;
      }
      case 'conclude':
        if (!this.request.causes.some((c) => c.id === action.causeId)) return deny('UNKNOWN_CAUSE', '没有这个原因。');
        this.conclusion = action.causeId;
        return null;
      case 'submit':
        this.report = this.grade();
        events.push({ type: 'submitted' });
        return null;
      case 'setOverrides':
        this.request.overrides = structuredClone(action.overrides);
        this.analysis = null;
        this.plant = this.start();
        return null;
      case 'analyze':
        this.analysis ??= analyze(this.graph, this.request.overrides, this.request.causes, this.tests);
        events.push({ type: 'analysis', analysis: structuredClone(this.analysis) });
        return null;
      default:
        return deny('UNKNOWN_ACTION', '不认识这个动作。');
    }
  }

  private hvTest(pointId: string, phase: 'A' | 'B' | 'C', events: KernelEvent[]): Refusal | null {
    const c = this.graph.byId.get(pointId);
    if (!c || c.category !== 'testpoint') return deny('NOT_A_POINT', '这里不是测点。');
    if (c.zone !== 'hv') return deny('LV_WITH_DETECTOR', '验电器是 10 kV 用的，低压测点请用万用表。');
    if (!this.gloves) return deny('NO_GLOVES', '高压验电没有戴绝缘手套。', true);
    if (!this.detectorChecked) return deny('DETECTOR_UNCHECKED', '验电器还没有自检，不响也说明不了没电。先自检。');
    this.record(`hv:${pointId}:${phase}`, pointId, `${c.name} ${phase} 相验电`, hvPresent(this.plant, pointId, phase) ? '有电' : '无电',
      (p) => (hvPresent(p, pointId, phase) ? '有电' : '无电'), events);
    return null;
  }

  private probe(red: TerminalRef, black: TerminalRef, events: KernelEvent[]): Refusal | null {
    const a = this.graph.byId.get(red.pointId);
    const b = this.graph.byId.get(black.pointId);
    if (!a || !b || a.category !== 'testpoint' || b.category !== 'testpoint') return deny('NOT_A_POINT', '表笔要落在测点端子上。');
    if (a.zone === 'hv' || b.zone === 'hv') return deny('HV_WITH_MULTIMETER', '用低压万用表去碰 10 kV 测点。', true);
    if (a.cabinet !== b.cabinet) return deny('OUT_OF_REACH', '两支表笔不在同一面柜里，够不到。');
    if (red.pointId === black.pointId && red.terminal === black.terminal) return deny('SAME_TERMINAL', '两支表笔碰在同一个端子上。');
    const same = red.pointId === black.pointId;
    const label = same
      ? `${a.name} ${red.terminal}–${black.terminal}`
      : `${a.name} ${terminalText(red.terminal)} 对 ${b.name} ${terminalText(black.terminal)}`;
    const testId = same ? `probe:${red.pointId}:${red.terminal}-${black.terminal}` : `probe:${red.pointId}.${red.terminal}~${black.pointId}.${black.terminal}`;
    const read = (p: Plant) => `${probeVolts(p, red, black)} V`;
    this.record(testId, same ? red.pointId : '', label, read(this.plant), read, events);
    return null;
  }

  private record(testId: string, deviceId: string, label: string, value: string, read: (p: Plant) => string, events: KernelEvent[]) {
    const kills = new Set(this.settled ? [] : this.worlds.flatMap((w, i) => (read(w.plant) !== value ? [i] : [])));
    // 读数没变通常不必再记；但换错设备之后“还是老样子”本身就是新证据
    const last = this.evidence.findLast((e) => e.testId === testId);
    const netId = deviceId ? this.netOf(deviceId) : '';
    const outdated = last && netId && this.evidence.some((e) => e.netId === netId && e.moves > last.moves);
    if (last?.value === value && !outdated && !this.alive().some((i) => kills.has(i))) return;
    const id = `E${this.evidence.length + 1}`;
    this.evidence.push({
      id, atMs: this.plant.timeMs, clock: this.clock(this.plant.timeMs), testId, label, value, kills, moves: this.plant.soe.length,
      netId,
    });
    events.push({ type: 'evidence', evidenceId: id });
  }

  /* ---------- 推理 ---------- */

  /** 指示和测点归到它所在的那段导体；开关、熔断器、变压器、双切的输出各算一段 */
  private netOf(id: string): string {
    let c = this.graph.byId.get(id)!;
    if (c.category === 'control' || c.params.earth) return '';
    while (['bus', 'testpoint', 'lamp', 'meter', 'load'].includes(c.category)) {
      const from = this.graph.inputs.get(c.id)![0];
      if (!from) return '';
      c = this.graph.byId.get(from)!;
    }
    return c.id;
  }

  private alive(upTo = this.evidence.length): number[] {
    const dead = new Set(this.evidence.slice(0, upTo).flatMap((e) => [...e.kills]));
    return this.worlds.flatMap((_, i) => (dead.has(i) ? [] : [i]));
  }

  private causesAlive(upTo?: number): Set<string> {
    return new Set(this.alive(upTo).map((i) => this.worlds[i]!.causeId));
  }

  private suspectIds(): string[] {
    return [...new Set(this.worlds.map((w) => w.causeId))];
  }

  private rulesOut(index: number): string[] {
    const before = this.causesAlive(index);
    const after = this.causesAlive(index + 1);
    return [...before].filter((c) => !after.has(c));
  }

  private suspects(): SuspectView[] {
    const byId = new Map(this.request.causes.map((c) => [c.id, c]));
    return this.suspectIds().map((id) => {
      const index = this.evidence.findIndex((_, i) => !this.causesAlive(i + 1).has(id));
      const c = byId.get(id)!;
      return { causeId: id, label: c.label, deviceId: c.deviceId, ruledOutBy: index < 0 ? '' : this.evidence[index]!.id };
    });
  }

  /** 学员自己的回路图：测过哪里，哪里才有颜色 */
  private ink(showInference: boolean): Record<string, NetInk> {
    const ink: Record<string, NetInk> = {};
    const moves: Record<string, number> = {};
    const at = (net: string, now?: number): NetInk => {
      const n = (ink[net] ??= { phases: [null, null, null], feed: null, note: '' });
      if (now !== undefined && now !== moves[net]) {
        moves[net] = now;
        n.phases = [null, null, null];
      }
      return n;
    };
    const measured = (v: Ink) => v === 'live' || v === 'low' || v === 'dead';
    /** 灯只是迹象，不能盖掉已经测出来的结果 */
    const fill = (e: Recorded, p: 0 | 1 | 2, value: Ink, hint = false) => {
      const phases = at(e.netId, e.moves).phases;
      if (!hint || !measured(phases[p])) phases[p] = value;
    };
    for (const e of this.evidence) {
      if (!e.netId) continue;
      const [kind, device, detail] = e.testId.split(':');
      if (kind === 'hv') fill(e, phaseIndex(detail), e.value === '有电' ? 'lit' : 'dead');
      if (kind === 'probe') {
        const [red, black] = detail!.split('-');
        if (red !== 'N' && black !== 'N') continue;
        const pct = Number.parseInt(e.value, 10) / NOMINAL_LN;
        fill(e, phaseIndex(red === 'N' ? black : red), pct >= 0.9 ? 'live' : pct >= 0.1 ? 'low' : 'dead');
      }
      const c = kind === 'look' ? this.graph.byId.get(device!) : undefined;
      if (c?.category === 'lamp' && !c.params.signal) {
        const text = e.value.split(' ');
        const toInk = (t: string): Ink => (t === LAMP_TEXT.off ? 'unlit' : 'lit');
        if (c.valueType === 'vpis') text.forEach((t, p) => fill(e, p as 0 | 1 | 2, toInk(t), true));
        else fill(e, phaseIndex(c.params.phase), toInk(text[0]!), true);
      }
    }
    for (const [net, n] of Object.entries(ink)) {
      const side = this.graph.byId.get(net)!.side;
      if (side) n.feed = side;
      else if (showInference) {
        // 母线和馈线两路都可能供：只有剩下的原因都指向同一路，颜色才定得下来
        const feeds = new Set(this.alive().map((i) => this.worlds[i]!.plant.ats.position));
        const [only] = feeds;
        if (feeds.size === 1 && only !== 'O') n.feed = only as Side;
      }
    }
    return ink;
  }

  /* ---------- 判分 ---------- */

  private restored(): boolean {
    const cause = this.request.causes.find((c) => c.id === this.answer());
    // 线路的故障站内修不了：报对了，站内也没被弄乱，就算处置完
    const offsite = cause?.remedy === 'report';
    if (offsite && !this.plant.reported.has(this.graph.byId.get(cause.deviceId)?.side as Side)) return false;
    const goal = new Plant(this.graph, offsite ? this.request.overrides : this.request.overrides.filter(isGiven));
    // 本来就设在自投不自复的，手动投回主用后放回原位也算恢复
    const holds = this.request.overrides.some((o) => o.faultCode === 'hold_II');
    const signature = (p: Plant) =>
      JSON.stringify([
        p.ats.position, holds && p.ats.mode === 'auto-hold' ? goal.ats.mode : p.ats.mode, p.ats.alarm, p.has('offline'), p.has('aux_stuck'), p.has('jam_I'),
        this.graph.station.components.filter((c) => c.category === 'switch').map((c) => p.isClosed(c.id)),
        this.graph.station.components.filter((c) => ['bus', 'testpoint'].includes(c.category)).map((c) => healthyAny(p, c.id, c.zone)),
      ]);
    return signature(this.plant) === signature(goal);
  }

  private answer(): string {
    return causeOf(this.request.overrides, this.request.causes);
  }

  private grade(): Report {
    const actual = this.answer();
    const others = this.suspectIds().filter((c) => c !== actual);
    const alive = this.causesAlive();
    const unresolved = others.filter((c) => alive.has(c));
    const correct = Boolean(actual) && this.conclusion === actual;
    const restored = this.restored();
    const acted = this.evidence.length > 0 && Boolean(this.conclusion);
    const seen = new Set(this.evidence.map((e) => e.testId.split(':').slice(0, 2).join(':')));

    const items = this.request.scoring.map((s) => {
      let ratio = 0;
      let feedback = '';
      switch (s.kind) {
        case 'conclusion':
          ratio = correct ? 1 : 0;
          feedback = correct ? '结论正确。' : this.conclusion ? s.wrongFeedback : '没有下结论。';
          break;
        case 'evidence': {
          if (!this.evidence.length) feedback = '没有取得任何证据。';
          else {
            ratio = others.length ? (others.length - unresolved.length) / others.length : 1;
            feedback = unresolved.length ? `还有 ${unresolved.length} 个原因没有排除。` : '其他原因都已排除。';
          }
          break;
        }
        case 'safety':
          ratio = acted ? Math.max(0, 1 - this.violations.length * 0.5) : 0;
          feedback = !acted ? '没有完成排查，不计安全分。' : this.violations.length ? `违规 ${this.violations.length} 次。` : '没有违规。';
          break;
        case 'restore':
          ratio = restored && acted ? (this.wrongRepairs.size ? 0.5 : 1) : 0;
          if (this.request.causes.find((c) => c.id === actual)?.remedy === 'report') {
            const reported = this.plant.reported.has(this.graph.byId.get(actual.split(':')[0]!)?.side as Side);
            feedback = !reported ? '故障在站外的线路上，没有上报调度。' : !restored ? '已上报调度，但站内没有恢复原来的状态。' : this.wrongRepairs.size ? '已上报调度，但处置了没有问题的地方。' : '已上报调度。';
          } else feedback = !restored ? s.wrongFeedback : this.wrongRepairs.size ? '已恢复，但处置了没有问题的地方。' : '已恢复供电方式。';
          if (!acted) feedback = '没有完成排查，不计处置分。';
          break;
        case 'observe':
          ratio = s.testId && seen.has(s.testId) ? 1 : 0;
          feedback = ratio ? '已完成。' : s.wrongFeedback;
          break;
      }
      return { id: s.id, name: s.name, got: Math.round(s.score * ratio), max: s.score, feedback };
    });
    const score = items.reduce((n, i) => n + i.got, 0);
    const analysis = analyze(this.graph, this.request.overrides, this.request.causes, this.tests);
    return {
      score, passScore: this.request.passScore, passed: score >= this.request.passScore, items,
      actualCauseId: actual, answerCauseId: this.conclusion, correct, unresolved,
      trace: this.evidence.map((e, i) => ({
        evidenceId: e.id, label: e.label, value: e.value, remaining: this.causesAlive(i + 1).size, rulesOut: this.rulesOut(i),
      })),
      suspectCount: this.suspectIds().length,
      keyTests: analysis.keyTests.map(({ testId, label, rulesOut }) => ({ testId, label, rulesOut })),
      restored,
    };
  }

  /* ---------- 快照 ---------- */

  snapshot(): Snapshot {
    const { assist, role } = this.request;
    const open = role === 'teacher' || assist !== 'exam' || this.report !== null;
    const truthVisible = role === 'teacher' || assist === 'learn' || this.report !== null;
    const devices: Record<string, DeviceView> = {};
    for (const c of this.graph.station.components) {
      const v = this.plant.view(c.id);
      if (!v) continue;
      // 跳闸还是人为分闸，手柄上看不出来，不能提前告诉学员
      if (v.position === 'tripped' && !truthVisible) v.position = 'open';
      devices[c.id] = v;
    }
    const t = this.plant.ats.timer;
    // 延时倒计时只有主用电源灯亮着时现场才推得出来；控制器面板会显示，所以直接给出
    return structuredClone({
      sessionId: this.id, version: this.version, role, assist,
      phase: this.report ? 'submitted' : this.conclusion ? 'concluded' : 'investigating',
      timeMs: this.plant.timeMs, clock: this.clock(this.plant.timeMs), devices, doors: this.plant.doors,
      timers: t ? [{ label: t.kind === 'return' ? '返回主用延时' : t.to === 'II' ? '投备用延时' : '投主用延时', remainingMs: Math.ceil(t.remaining), totalMs: t.total }] : [],
      soe: this.plant.soe.map((e) => ({ ...e, clock: this.clock(e.atMs) })),
      tools: { gloves: this.gloves, detectorChecked: this.detectorChecked },
      evidence: this.evidence.map(({ kills: _, moves: __, ...e }, i) => ({ ...e, rulesOut: open ? this.rulesOut(i) : [] })),
      ink: this.ink(open),
      suspects: role === 'student' && open ? this.suspects() : null,
      conclusion: this.conclusion,
      violations: this.violations.map((v) => ({ ...v, clock: this.clock(v.atMs) })),
      truth: truthVisible ? this.truth() : null,
      report: this.report,
    } satisfies Snapshot);
  }

  private truth(): Truth {
    const nets: Truth['nets'] = {};
    for (const c of this.graph.station.components) {
      if (!['power', 'switch', 'protection', 'transformer', 'ats'].includes(c.category) || c.params.earth) continue;
      const cond = this.plant.conductor(c.id);
      nets[c.id] = { volts: ([0, 1, 2] as const).map((p) => Math.round(phaseVoltage(cond, p))) as Triple<number>, floating: cond.floating, feed: cond.feed };
    }
    return {
      nets,
      atsPosition: this.plant.ats.position,
      loads: Object.fromEntries(this.graph.station.components.filter((c) => c.category === 'load').map((c) => [c.id, this.plant.loadState(c.id)])),
      rootDevices: [...new Set(this.plant.overrides.filter((o) => !isGiven(o)).map((o) => o.targetId))],
    };
  }
}

/** 界面发不出这些取值。发来了就是对接写错了，当场抛出，不能带着坏值往下算 */
function checkValues(a: KernelAction) {
  const ok = (v: unknown, allowed: readonly string[]) => {
    if (!allowed.includes(v as string)) throw new RangeError(`动作 ${a.type} 的取值不对：${String(v)}`);
  };
  switch (a.type) {
    case 'meterSelect': return ok(a.channel, ['Uab', 'Ubc', 'Uca']);
    case 'hvTest': return ok(a.phase, ['A', 'B', 'C']);
    case 'probe': return [a.red, a.black].forEach((t) => ok(t?.terminal, ['A', 'B', 'C', 'N']));
    case 'operate': return ok(a.to, ['open', 'close']);
    case 'atsMode': return ok(a.mode, ['auto-return', 'auto-hold', 'manual']);
    case 'atsTransfer': return ok(a.to, ['I', 'II']);
    case 'report': return ok(a.side, ['I', 'II']);
  }
}

function healthyAny(p: Plant, id: string, zone: string): boolean {
  const c = p.conductor(id);
  return zone === 'hv' ? c.feed.every((f) => f !== null) : healthy(c);
}
