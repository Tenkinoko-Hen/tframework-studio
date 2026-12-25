/**
 * 内核契约。界面只认识这个文件，不认识任何求解代码。
 *
 * 换内核（例如 C# 编译成 .NET 8 Browser WASM）时，实现 TrainingKernel 的四个方法即可。
 * 所有入参和返回值都是纯 JSON：没有函数、Map、Set、undefined 语义，也不依赖对象引用相等。
 * 稳定编号（deviceId）是图元、三维部件、测点和评分之间唯一的关联方式。
 */

export const CONTRACT_VERSION = '1.0';

/** Ⅰ = 一级贯通（主用），Ⅱ = 综合贯通（备用） */
export type Side = 'I' | 'II';
export type Phase = 'A' | 'B' | 'C';
export type Terminal = Phase | 'N';
export type Triple<T> = [T, T, T];

/* ---------- 站体与题目：对应四张 TSV ---------- */

export type Params = Record<string, string | number>;

export interface ComponentRow {
  id: string;
  name: string;
  zone: string;
  category: string;
  baseValue: 0 | 1;
  valueType: string;
  meshId: string;
  /** 以下为 3.0 新增列 */
  side: Side | '';
  cabinet: string;
  params: Params;
}

export interface ConnectionRow {
  id: string;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  kind: string;
}

export interface RuleRow {
  id: string;
  targetId: string;
  /** AND / OR / NOT 沿用 2.1；PRIORITY（双电源择一）与 INTERLOCK（操作闭锁）为 3.0 新增 */
  gateType: 'AND' | 'PRIORITY' | 'INTERLOCK';
  /** 前缀 ! 表示取反 */
  inputs: string[];
  params: Params;
  message: string;
}

export interface OverrideRow {
  faultId: string;
  targetId: string;
  value: 0 | 1;
  faultCode: string;
  paramNote: string;
  params: Params;
}

export interface StationModel {
  components: ComponentRow[];
  connections: ConnectionRow[];
  rules: RuleRow[];
}

/** 一个可能的原因。variants 是同一原因的不同相别等变体，学员不需要区分。 */
export interface Cause {
  id: string;
  label: string;
  deviceId: string;
  /** 站内能不能处理：repair 检修更换，operate 操作复位，report 上报调度 */
  remedy: 'repair' | 'operate' | 'report';
  variants: OverrideRow[][];
}

export interface ScoreItem {
  id: string;
  name: string;
  description: string;
  score: number;
  required: boolean;
  kind: 'conclusion' | 'evidence' | 'safety' | 'restore' | 'observe';
  /** kind = observe 时，要求取得过的证据，例如 look:M_TR、probe:TP_LV1、hv:TP_HV */
  testId?: string;
  wrongFeedback: string;
}

/* ---------- 会话 ---------- */

export type SessionRole = 'teacher' | 'student';
/** learn：随时提示；practice：每取得一条证据就更新原因清单；exam：交卷前不给任何反馈 */
export type Assist = 'learn' | 'practice' | 'exam';

export interface CreateSessionRequest {
  station: StationModel;
  overrides: OverrideRow[];
  role: SessionRole;
  assist: Assist;
  causes: Cause[];
  scoring: ScoreItem[];
  passScore: number;
  /** 学员到场时的钟点，只影响显示 */
  arrivalClock: string;
}

export type AtsMode = 'auto-return' | 'auto-hold' | 'manual';
export type MeterChannel = 'Uab' | 'Ubc' | 'Uca';

export interface TerminalRef {
  pointId: string;
  terminal: Terminal;
}

export type KernelAction =
  | { type: 'tick'; ms: number }
  /** 快进到没有延时在走 */
  | { type: 'skipTimers' }
  | { type: 'look'; deviceId: string }
  | { type: 'meterSelect'; deviceId: string; channel: MeterChannel }
  | { type: 'gloves'; on: boolean }
  | { type: 'detectorCheck' }
  | { type: 'hvTest'; pointId: string; phase: Phase }
  | { type: 'probe'; red: TerminalRef; black: TerminalRef }
  | { type: 'operate'; deviceId: string; to: 'open' | 'close' }
  | { type: 'door'; cabinetId: string; open: boolean }
  | { type: 'atsMode'; mode: AtsMode }
  | { type: 'atsTransfer'; to: Side }
  | { type: 'repair'; deviceId: string }
  | { type: 'report'; side: Side }
  | { type: 'conclude'; causeId: string }
  | { type: 'submit' }
  /** 以下两个只对老师会话开放 */
  | { type: 'setOverrides'; overrides: OverrideRow[] }
  | { type: 'analyze' };

export interface DispatchResult {
  ok: boolean;
  /** 状态版本号；没变就不用重取快照 */
  version: number;
  /** 被闭锁或安全规程拦下时的说明 */
  refusal: { code: string; message: string; violation: boolean } | null;
  events: KernelEvent[];
}

export type KernelEvent =
  | { type: 'evidence'; evidenceId: string }
  | { type: 'ats'; from: Side | 'O'; to: Side | 'O' }
  | { type: 'position'; deviceId: string; position: SwitchPosition }
  | { type: 'repaired'; deviceId: string }
  | { type: 'submitted' }
  | { type: 'analysis'; analysis: Analysis };

/* ---------- 快照：学员看得到的 ---------- */

export type SwitchPosition = 'closed' | 'open' | 'tripped';
/** blink：控制器认为这一路电源异常（欠压、缺相），与完全没电的 off 不同 */
export type LampState = 'on' | 'blink' | 'dim' | 'off';

/** 一台设备在柜面上可观察到的样子。字段缺省表示这台设备没有这种指示。 */
export interface DeviceView {
  id: string;
  position?: SwitchPosition;
  lamp?: LampState;
  /** 三相带电显示 */
  lamps?: Triple<LampState>;
  reading?: { value: number | null; unit: string; channel?: MeterChannel };
  /** 机械指示牌已翻出 */
  flag?: boolean;
  mode?: AtsMode;
  /** 要打开柜门才看得到的内容，看不到时为 null */
  inspect?: string | null;
  /** 熔断器哪几相断了。和 inspect 一样，要打开柜门才有 */
  blown?: Triple<boolean>;
}

export interface SoeEntry {
  atMs: number;
  clock: string;
  deviceId: string;
  text: string;
}

export interface Evidence {
  id: string;
  atMs: number;
  clock: string;
  testId: string;
  /** 证据落在回路图的哪一段导体上；只看指示不落点时为空 */
  netId: string;
  label: string;
  value: string;
  /** 练习中：这条证据排除掉的原因。考核交卷前为空 */
  rulesOut: string[];
}

/**
 * live / low / dead 是测出来的，验电器自检过再测出“无电”也算 dead；lit / unlit 只是指示灯亮灭、验电器会响给的迹象。
 * 灯亮不等于电压正常，灯灭也不等于无电，所以两者在图上必须分得开。
 */
export type Ink = 'live' | 'low' | 'dead' | 'lit' | 'unlit' | null;

export interface NetInk {
  phases: Triple<Ink>;
  /** 证据足以确定由哪一路供电时才有值 */
  feed: Side | null;
  note: string;
}

export interface SuspectView {
  causeId: string;
  label: string;
  deviceId: string;
  /** 排除它的证据编号；空串表示仍说得通 */
  ruledOutBy: string;
}

export interface TimerView {
  label: string;
  remainingMs: number;
  totalMs: number;
}

export interface Snapshot {
  sessionId: string;
  version: number;
  role: SessionRole;
  assist: Assist;
  phase: 'investigating' | 'concluded' | 'submitted';
  timeMs: number;
  clock: string;
  devices: Record<string, DeviceView>;
  doors: Record<string, boolean>;
  timers: TimerView[];
  soe: SoeEntry[];
  tools: { gloves: boolean; detectorChecked: boolean };
  evidence: Evidence[];
  ink: Record<string, NetInk>;
  /** 练习和学习模式给出；考核模式在交卷前为 null */
  suspects: SuspectView[] | null;
  conclusion: string;
  violations: { atMs: number; clock: string; message: string }[];
  /** 老师会话、学习模式，或交卷之后 */
  truth: Truth | null;
  report: Report | null;
}

/* ---------- 真相：老师看得到的 ---------- */

export interface NetTruth {
  volts: Triple<number>;
  /** 断相后经变压器绕组串回来的电压，不是电源直接供的 */
  floating: Triple<boolean>;
  feed: Triple<Side | null>;
}

export interface Truth {
  nets: Record<string, NetTruth>;
  /** 双切主触头的真实位置，指示灯可能与它不符 */
  atsPosition: Side | 'O';
  loads: Record<string, 'ok' | 'low' | 'off'>;
  rootDevices: string[];
}

/* ---------- 出题分析 ---------- */

export interface Observation {
  testId: string;
  deviceId: string;
  cabinet: string;
  label: string;
  normal: string;
  now: string;
  changed: boolean;
}

export interface Analysis {
  /** 学员到场第一眼看到的现象，用来圈定“同一现象”的其他原因 */
  headline: { loads: 'ok' | 'low' | 'off' | 'partial'; ats: Side | 'O'; rtuOnline: boolean };
  observations: Observation[];
  /** 当前设置对应的原因；老师组合了多处故障时为空串 */
  causeId: string;
  /** 现象相同、需要学员排除的其他原因 */
  confusable: { causeId: string; label: string; deviceId: string; separatedBy: string[] }[];
  /** 能把其他原因全部排除的最少证据，先列最能缩小范围的 */
  keyTests: { testId: string; label: string; now: string; rulesOut: string[] }[];
  /** 用现有测点无论如何也分不开的原因 */
  indistinct: string[];
}

export interface Report {
  score: number;
  passScore: number;
  passed: boolean;
  items: { id: string; name: string; got: number; max: number; feedback: string }[];
  actualCauseId: string;
  answerCauseId: string;
  correct: boolean;
  /** 交卷时仍未排除的其他原因 */
  unresolved: string[];
  /** 逐条回放：每条证据之后还剩几个说得通的原因 */
  trace: { evidenceId: string; label: string; value: string; remaining: number; rulesOut: string[] }[];
  suspectCount: number;
  keyTests: { testId: string; label: string; rulesOut: string[] }[];
  restored: boolean;
}

/* ---------- 接口 ---------- */

export interface KernelInfo {
  name: string;
  version: string;
  contract: string;
}

export interface TrainingKernel {
  readonly info: KernelInfo;
  createSession(request: CreateSessionRequest): string;
  dispatch(sessionId: string, action: KernelAction): DispatchResult;
  getSnapshot(sessionId: string): Snapshot;
  dispose(sessionId: string): void;
}
