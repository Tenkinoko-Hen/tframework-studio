import type { ComponentRow, ConnectionRow, Params, RuleRow, Side, StationModel } from '../kernel/contract.ts';

/**
 * 站体数据。正面一级贯通、背面综合贯通，各有独立的变压器和高压熔断器组，
 * 在双切柜汇合后供 NI-1 / NI-2 / NI-3 与 RTU。
 *
 * 一级贯通侧沿用 2.1 的设备编号（HV_IN、QF101、FU103、T1、Q401、TP_LV1、ATS、LV_BUS、RTU、READY），
 * 综合贯通侧为 3.0 新增。编号一经发布不再改名：图元、三维部件、评分都靠它关联。
 */

export const RIG_ID = 'RIG-RAIL-BOXSUB-10KV-DUAL';
export const RIG_REVISION = '3.0.0';
export const CORE_VERSION = 'tf-core-rail-3.0';

export const SIDE_NAME: Record<Side, string> = { I: '一级贯通', II: '综合贯通' };

export interface Cabinet {
  id: string;
  name: string;
  face: '正面' | '背面';
  side: Side | '';
  kind: 'hv' | 'tr' | 'lv';
}

/**
 * 已知条件给出了柜型和正背面的贯通归属；双切柜、NI 柜和 RTU 柜具体排在哪一面没有给出，
 * 这里的排列是演示假设，改这张表即可，三维与二维会一起变。
 */
export const CABINETS: Cabinet[] = [
  { id: 'H1', name: '高压进线柜', face: '正面', side: 'I', kind: 'hv' },
  { id: 'H2', name: '高压出线柜', face: '正面', side: 'I', kind: 'hv' },
  { id: 'H3', name: '变出柜', face: '正面', side: 'I', kind: 'hv' },
  { id: 'TR1', name: '变压器室', face: '正面', side: 'I', kind: 'tr' },
  { id: 'L1', name: '低压总进线柜', face: '正面', side: 'I', kind: 'lv' },
  { id: 'S', name: '双切柜', face: '正面', side: '', kind: 'lv' },
  { id: 'R', name: 'RTU 远动柜', face: '正面', side: '', kind: 'lv' },
  { id: 'H4', name: '高压进线柜', face: '背面', side: 'II', kind: 'hv' },
  { id: 'H5', name: '高压出线柜', face: '背面', side: 'II', kind: 'hv' },
  { id: 'H6', name: '变出柜', face: '背面', side: 'II', kind: 'hv' },
  { id: 'TR2', name: '变压器室', face: '背面', side: 'II', kind: 'tr' },
  { id: 'L2', name: '低压总进线柜', face: '背面', side: 'II', kind: 'lv' },
  { id: 'N1', name: 'NI-1 空调柜', face: '背面', side: '', kind: 'lv' },
  { id: 'N2', name: 'NI-2 通信柜', face: '背面', side: '', kind: 'lv' },
  { id: 'N3', name: 'NI-3 直放站柜', face: '背面', side: '', kind: 'lv' },
];

export const cabinetTitle = (id: string): string => {
  const c = CABINETS.find((x) => x.id === id);
  if (!c) return id;
  return c.side ? `${SIDE_NAME[c.side]} ${c.name}` : c.name;
};

type Draft = [
  id: string,
  name: string,
  zone: string,
  category: string,
  valueType: string,
  cabinet: string,
  params?: Params,
];

const row =
  (side: Side | '') =>
  ([id, name, zone, category, valueType, cabinet, params = {}]: Draft): ComponentRow => ({
    id,
    name,
    zone,
    category,
    baseValue: 1,
    valueType,
    meshId: `MESH_${id}`,
    side,
    cabinet,
    params,
  });

/**
 * 电源电压取值是演示假设：两路略有不同（低压侧约 231 V 与 226 V，都在 GB/T 12325 的限值内），
 * 学员可以凭母线读数认出它跟着哪一路走。
 */
const primary: Draft[] = [
  ['HV_IN', '一级贯通进线', 'hv', 'power', 'voltage_hv', 'H1', { kv: 10.0, deg: 0 }],
  ['VP101', '进线带电显示器', 'hv', 'lamp', 'vpis', 'H1'],
  ['QF101', '进线负荷开关', 'hv', 'switch', 'boolean', 'H1'],
  ['HV_BUS', '10 kV 母线', 'hv', 'bus', 'voltage_hv', 'H2'],
  ['QF102', '出线负荷开关', 'hv', 'switch', 'boolean', 'H2'],
  ['HV_OUT', '出线带电显示器', 'hv', 'lamp', 'vpis', 'H2'],
  ['QF103', '变出负荷开关', 'hv', 'switch', 'boolean', 'H3', { fuse: 'FU103' }],
  ['ES103', '变出接地开关', 'hv', 'switch', 'boolean', 'H3', { earth: 1 }],
  ['TP_HV', '熔断器上口验电点', 'hv', 'testpoint', 'voltage_hv', 'H3'],
  ['FU103', '高压熔断器组', 'hv', 'protection', 'boolean', 'H3', { trips: 'QF103' }],
  ['FF103', '熔断指示牌', 'hv', 'lamp', 'flag', 'H3', { signal: 'striker:FU103' }],
  ['VP103', '变出带电显示器', 'hv', 'lamp', 'vpis', 'H3'],
  ['T1', '10/0.4 kV 变压器', 'tr', 'transformer', 'boolean', 'TR1', { group: 'Dyn11', trips: 'QF103' }],
  ['TC1', '变压器温控器', 'tr', 'meter', 'temperature', 'TR1', { signal: 'temp:T1' }],
  ['TP_T1', '总进线断路器上口', 'lv', 'testpoint', 'voltage_lv', 'L1'],
  ['M_TR', '总进线电压表', 'lv', 'meter', 'voltage_lv', 'L1'],
  ['Q401', '低压总进线断路器', 'lv', 'switch', 'boolean', 'L1'],
  ['TP_Q401', '总进线断路器下口', 'lv', 'testpoint', 'voltage_lv', 'L1'],
  ['TP_LV1', '双切主用输入端子', 'ats', 'testpoint', 'voltage_lv', 'S'],
  ['FS1', '主用采样保险', 'ats', 'protection', 'boolean', 'S'],
  ['TP_FS1', '主用采样端子', 'ats', 'testpoint', 'voltage_lv', 'S'],
];

const twin: Record<string, string> = {
  HV_IN: 'HV_IN2', VP101: 'VP201', QF101: 'QF201', HV_BUS: 'HV_BUS2', QF102: 'QF202', HV_OUT: 'HV_OUT2',
  QF103: 'QF203', ES103: 'ES203', TP_HV: 'TP_HV2', FU103: 'FU203', FF103: 'FF203', VP103: 'VP203', T1: 'T2', TC1: 'TC2',
  TP_T1: 'TP_T2', M_TR: 'M_TR2', Q401: 'Q402', TP_Q401: 'TP_Q402', TP_LV1: 'TP_LV2', FS1: 'FS2', TP_FS1: 'TP_FS2',
};
const twinCabinet: Record<string, string> = { H1: 'H4', H2: 'H5', H3: 'H6', TR1: 'TR2', L1: 'L2', S: 'S' };

/** 综合贯通侧与一级贯通侧结构相同，逐台对应 */
const backup: Draft[] = primary.map(([id, name, zone, category, valueType, cabinet, params]) => {
  const mapped = Object.fromEntries(
    Object.entries(params ?? {}).map(([k, v]) => [
      k,
      typeof v === 'string' ? v.replace(/[A-Z]+_?[A-Z]*\d*$/, (m) => twin[m] ?? m) : v,
    ]),
  );
  return [
    twin[id]!,
    name.replace('一级贯通', '综合贯通').replace('主用', '备用'),
    zone,
    category,
    valueType,
    twinCabinet[cabinet]!,
    id === 'HV_IN' ? { kv: 9.8, deg: -8 } : mapped,
  ];
});

const shared: Draft[] = [
  ['ATS', '双电源切换装置', 'ats', 'ats', 'boolean', 'S'],
  ['SA_ATS', '工作方式开关', 'ats', 'control', 'mode', 'S', { signal: 'ats:mode' }],
  ['L_I_OK', '主用电源灯', 'ats', 'lamp', 'boolean', 'S', { signal: 'ats:ok:I' }],
  ['L_II_OK', '备用电源灯', 'ats', 'lamp', 'boolean', 'S', { signal: 'ats:ok:II' }],
  ['L_I_ON', '主用合闸灯', 'ats', 'lamp', 'boolean', 'S', { signal: 'ats:on:I' }],
  ['L_II_ON', '备用合闸灯', 'ats', 'lamp', 'boolean', 'S', { signal: 'ats:on:II' }],
  ['L_ATS_ALM', '切换故障灯', 'ats', 'lamp', 'boolean', 'S', { signal: 'ats:alarm' }],
  ['LV_BUS', '0.4 kV 母线', 'lv', 'bus', 'voltage_lv', 'S'],
  ['M_BUS', '母线电压表', 'lv', 'meter', 'voltage_lv', 'S'],
  ['TP_BUS', '双切输出端子', 'lv', 'testpoint', 'voltage_lv', 'S'],
  ['QF_NI1', '空调馈线断路器', 'lv', 'switch', 'boolean', 'N1'],
  ['TP_NI1', '空调馈线端子', 'lv', 'testpoint', 'voltage_lv', 'N1'],
  ['L_NI1', '空调运行灯', 'lv', 'lamp', 'boolean', 'N1', { phase: 'A' }],
  ['LD_NI1', '空调', 'lv', 'load', 'boolean', 'N1', { phases: 'ABC' }],
  ['QF_NI2', '通信馈线断路器', 'lv', 'switch', 'boolean', 'N2'],
  ['TP_NI2', '通信馈线端子', 'lv', 'testpoint', 'voltage_lv', 'N2'],
  ['L_NI2', '通信运行灯', 'lv', 'lamp', 'boolean', 'N2', { phase: 'B' }],
  ['LD_NI2', '通信设备', 'lv', 'load', 'boolean', 'N2', { phases: 'B' }],
  ['QF_NI3', '直放站馈线断路器', 'lv', 'switch', 'boolean', 'N3'],
  ['TP_NI3', '直放站馈线端子', 'lv', 'testpoint', 'voltage_lv', 'N3'],
  ['L_NI3', '直放站运行灯', 'lv', 'lamp', 'boolean', 'N3', { phase: 'C' }],
  ['LD_NI3', '直放站', 'lv', 'load', 'boolean', 'N3', { phases: 'C' }],
  ['RTU', '远动终端', 'rtu', 'control', 'boolean', 'R', { battery: 1 }],
  ['L_RTU', '通信在线灯', 'rtu', 'lamp', 'boolean', 'R', { signal: 'rtu:online' }],
  ['SOE', '事件顺序记录', 'rtu', 'meter', 'soe', 'R', { signal: 'rtu:soe' }],
  ['READY', '综合正常灯', 'rtu', 'lamp', 'boolean', 'R', { signal: 'rule' }],
  ['TEL_I', '问调度：一级贯通线路', 'rtu', 'meter', 'line', 'R', { signal: 'line:HV_IN' }],
  ['TEL_II', '问调度：综合贯通线路', 'rtu', 'meter', 'line', 'R', { signal: 'line:HV_IN2' }],
];

const link = (from: string, to: string, kind: string): ConnectionRow => ({
  id: `c-${from}-${to}`.toLowerCase().replaceAll('_', ''),
  from,
  fromPort: 'out',
  to,
  toPort: 'in',
  kind,
});

const primaryLinks: [string, string, string][] = [
  ['HV_IN', 'VP101', 'signal'], ['HV_IN', 'QF101', 'hv'], ['QF101', 'HV_BUS', 'hv'],
  ['HV_BUS', 'QF102', 'hv'], ['QF102', 'HV_OUT', 'signal'], ['HV_BUS', 'QF103', 'hv'],
  ['QF103', 'TP_HV', 'hv'], ['QF103', 'FU103', 'hv'], ['FU103', 'VP103', 'signal'], ['FU103', 'T1', 'hv'],
  ['T1', 'TP_T1', 'lv'], ['T1', 'M_TR', 'signal'], ['T1', 'Q401', 'lv'],
  ['Q401', 'TP_Q401', 'lv'], ['Q401', 'TP_LV1', 'lv'], ['TP_LV1', 'FS1', 'signal'], ['FS1', 'TP_FS1', 'signal'],
];

export const CONNECTIONS: ConnectionRow[] = [
  ...primaryLinks.map(([a, b, k]) => link(a, b, k)),
  ...primaryLinks.map(([a, b, k]) => link(twin[a]!, twin[b]!, k)),
  link('TP_LV1', 'ATS', 'lv'),
  link('TP_LV2', 'ATS', 'lv'),
  link('ATS', 'LV_BUS', 'lv'),
  link('LV_BUS', 'M_BUS', 'signal'),
  link('LV_BUS', 'TP_BUS', 'lv'),
  ...(['NI1', 'NI2', 'NI3'] as const).flatMap((n) => [
    link('LV_BUS', `QF_${n}`, 'lv'),
    link(`QF_${n}`, `TP_${n}`, 'lv'),
    link(`QF_${n}`, `L_${n}`, 'signal'),
    link(`QF_${n}`, `LD_${n}`, 'lv'),
  ]),
];

export const COMPONENTS: ComponentRow[] = [
  ...primary.map(row('I')),
  ...backup.map(row('II')),
  ...shared.map(row('')),
];

const rule = (
  id: string,
  targetId: string,
  gateType: RuleRow['gateType'],
  inputs: string[],
  message = '',
  params: Params = {},
): RuleRow => ({ id, targetId, gateType, inputs, params, message });

/** 闭锁也是数据：INTERLOCK 的 targetId 写成“动作:对象”，inputs 全部满足才放行。 */
const interlocks = (qf: string, es: string, door: string): RuleRow[] => [
  rule(`il-${es}-close`.toLowerCase(), `close:${es}`, 'INTERLOCK', [`!${qf}`], '负荷开关还在合位，不能合接地开关。先分负荷开关。'),
  rule(`il-${door}-open`.toLowerCase(), `door:${door}`, 'INTERLOCK', [`!${qf}`, es], '变出柜没有接地，柜门闭锁。先分负荷开关，再合接地开关。', { violation: 1 }),
  rule(`il-${es}-open`.toLowerCase(), `open:${es}`, 'INTERLOCK', [`!door:${door}`], '柜门还开着，不能分接地开关。先关好柜门。'),
  rule(`il-${qf}-close`.toLowerCase(), `close:${qf}`, 'INTERLOCK', [`!${es}`, `!door:${door}`], '接地开关还在合位或柜门没关，负荷开关合不上。'),
];

export const RULES: RuleRow[] = [
  rule('rule-ats', 'ATS', 'PRIORITY', ['TP_FS1', 'TP_FS2'], '', {
    prefer: 'I',
    mode: 'auto-return',
    sense: '3ph',
    uvPct: 85,
    ovPct: 110,
    transferMs: 5000,
    returnMs: 30000,
  }),
  rule('rule-ready', 'READY', 'AND', ['TP_LV1', 'TP_LV2', 'LV_BUS', 'RTU'], ''),
  ...interlocks('QF103', 'ES103', 'H3'),
  ...interlocks('QF203', 'ES203', 'H6'),
];

export const STATION: StationModel = { components: COMPONENTS, connections: CONNECTIONS, rules: RULES };

const byId = new Map(COMPONENTS.map((c) => [c.id, c]));

/** 带所属侧的完整名称，例如“一级贯通 高压熔断器组” */
export function deviceName(id: string): string {
  const c = byId.get(id);
  if (!c) return id;
  if (!c.side || /贯通|主用|备用/.test(c.name)) return c.name;
  return `${SIDE_NAME[c.side]} ${c.name}`;
}

export const component = (id: string): ComponentRow | undefined => byId.get(id);
export const twinOf = (id: string): string | undefined => twin[id];
