/**
 * 柜面布局。二维柜面和三维柜体都从这张表生成，同一个 deviceId 在两边位置一致。
 * 坐标单位是毫米感的抽象格：一块面板宽 600、高 900，原点在左上角。
 *
 * door   柜门上看得到、摸得到的东西
 * inside 开了低压柜门之后的端子和保险
 */
export type Widget =
  | { kind: 'lamp'; id: string; x: number; y: number; color: 'red' | 'green' | 'yellow' | 'white'; label: string }
  | { kind: 'vpis'; id: string; x: number; y: number; label: string }
  | { kind: 'meter'; id: string; x: number; y: number; label: string }
  | { kind: 'temp'; id: string; x: number; y: number; label: string }
  /** 高压负荷开关：操作孔 + 分合位置牌 */
  | { kind: 'rotary'; id: string; x: number; y: number; label: string }
  | { kind: 'earth'; id: string; x: number; y: number; label: string }
  | { kind: 'flag'; id: string; x: number; y: number; label: string }
  | { kind: 'breaker'; id: string; x: number; y: number; label: string }
  | { kind: 'knob'; id: string; x: number; y: number; label: string }
  /** 双切手动按钮，只在手动方式下起作用 */
  | { kind: 'transfer'; id: string; x: number; y: number; label: string }
  | { kind: 'hvpoint'; id: string; x: number; y: number; label: string }
  | { kind: 'terminals'; id: string; x: number; y: number; label: string }
  | { kind: 'minifuse'; id: string; x: number; y: number; label: string }
  /** 变出柜下部的熔断器室，闭锁解除后才打得开 */
  | { kind: 'fusebay'; id: string; x: number; y: number; label: string }
  | { kind: 'transformer'; id: string; x: number; y: number; label: string }
  | { kind: 'soe'; id: string; x: number; y: number; label: string }
  | { kind: 'phone'; id: string; x: number; y: number; label: string };

export interface PanelLayout {
  cabinet: string;
  door: Widget[];
  inside: Widget[];
  /** 柜门上的模拟母线。net 是这段线代表的导体，颜色跟着供电来源走 */
  mimic: { net: string; points: [number, number][] }[];
}

const hvIn = (cabinet: string, line: string, vp: string, qf: string): PanelLayout => ({
  cabinet,
  mimic: [{ net: line, points: [[300, 40], [300, 500]] }, { net: qf, points: [[300, 580], [300, 860]] }],
  door: [
    { kind: 'vpis', id: vp, x: 300, y: 230, label: '进线带电显示' },
    { kind: 'rotary', id: qf, x: 300, y: 540, label: '进线负荷开关' },
  ],
  inside: [],
});
const hvOut = (cabinet: string, bus: string, vp: string, qf: string): PanelLayout => ({
  cabinet,
  mimic: [{ net: bus, points: [[20, 60], [580, 60]] }, { net: bus, points: [[300, 60], [300, 280]] }, { net: qf, points: [[300, 360], [300, 860]] }],
  door: [
    { kind: 'rotary', id: qf, x: 300, y: 320, label: '出线负荷开关' },
    { kind: 'vpis', id: vp, x: 300, y: 650, label: '出线带电显示' },
  ],
  inside: [],
});
const hvTr = (cabinet: string, n: '1' | '2'): PanelLayout => ({
  cabinet,
  mimic: [
    { net: `QF${n}01`, points: [[20, 60], [200, 60], [200, 170]] },
    { net: `QF${n}03`, points: [[200, 250], [200, 530]] },
    { net: `FU${n}03`, points: [[200, 640], [200, 860]] },
  ],
  door: [
    { kind: 'rotary', id: `QF${n}03`, x: 200, y: 210, label: '变出负荷开关' },
    { kind: 'earth', id: `ES${n}03`, x: 460, y: 210, label: '接地开关' },
    { kind: 'hvpoint', id: n === '1' ? 'TP_HV' : 'TP_HV2', x: 420, y: 400, label: '熔断器上口验电点' },
    { kind: 'flag', id: `FF${n}03`, x: 470, y: 580, label: '熔断指示' },
    { kind: 'fusebay', id: `FU${n}03`, x: 200, y: 580, label: '高压熔断器' },
    { kind: 'vpis', id: `VP${n}03`, x: 420, y: 770, label: '变出带电显示' },
  ],
  inside: [],
});
const room = (cabinet: string, t: string, tc: string): PanelLayout => ({
  cabinet,
  mimic: [],
  door: [
    { kind: 'temp', id: tc, x: 300, y: 150, label: '绕组温度' },
    { kind: 'transformer', id: t, x: 300, y: 540, label: '10/0.4 kV 变压器' },
  ],
  inside: [],
});
const lvMain = (cabinet: string, n: '1' | '2'): PanelLayout => ({
  cabinet,
  mimic: [{ net: `T${n}`, points: [[300, 40], [300, 490]] }, { net: `Q40${n}`, points: [[300, 670], [300, 860]] }],
  door: [
    { kind: 'meter', id: n === '1' ? 'M_TR' : 'M_TR2', x: 300, y: 230, label: '总进线电压' },
    { kind: 'breaker', id: `Q40${n}`, x: 300, y: 580, label: '低压总进线断路器' },
  ],
  inside: [
    { kind: 'terminals', id: `TP_T${n}`, x: 300, y: 250, label: '断路器上口（来自变压器）' },
    { kind: 'terminals', id: `TP_Q40${n}`, x: 300, y: 650, label: '断路器下口（去双切柜）' },
  ],
});
const feeder = (cabinet: string, n: '1' | '2' | '3', what: string): PanelLayout => ({
  cabinet,
  mimic: [{ net: 'ATS', points: [[300, 40], [300, 470]] }, { net: `QF_NI${n}`, points: [[300, 650], [300, 860]] }],
  door: [
    { kind: 'lamp', id: `L_NI${n}`, x: 300, y: 220, color: 'red', label: `${what}运行` },
    { kind: 'breaker', id: `QF_NI${n}`, x: 300, y: 560, label: `${what}馈线断路器` },
  ],
  inside: [{ kind: 'terminals', id: `TP_NI${n}`, x: 300, y: 450, label: '馈线端子（断路器下口）' }],
});

export const PANELS: PanelLayout[] = [
  hvIn('H1', 'HV_IN', 'VP101', 'QF101'),
  hvOut('H2', 'QF101', 'HV_OUT', 'QF102'),
  hvTr('H3', '1'),
  room('TR1', 'T1', 'TC1'),
  lvMain('L1', '1'),
  {
    cabinet: 'S',
    mimic: [
      { net: 'Q401', points: [[170, 40], [170, 400], [270, 400]] },
      { net: 'Q402', points: [[430, 40], [430, 400], [330, 400]] },
      { net: 'ATS', points: [[300, 420], [300, 640]] },
    ],
    // 电源灯和合闸灯是两组独立的信号：一组来自输入端采样，一组来自触头位置
    door: [
      { kind: 'lamp', id: 'L_I_OK', x: 170, y: 140, color: 'green', label: '主用电源' },
      { kind: 'lamp', id: 'L_II_OK', x: 430, y: 140, color: 'green', label: '备用电源' },
      { kind: 'lamp', id: 'L_I_ON', x: 170, y: 300, color: 'red', label: '主用合闸' },
      { kind: 'lamp', id: 'L_II_ON', x: 430, y: 300, color: 'red', label: '备用合闸' },
      { kind: 'meter', id: 'M_BUS', x: 300, y: 500, label: '母线电压' },
      { kind: 'knob', id: 'SA_ATS', x: 150, y: 740, label: '工作方式' },
      { kind: 'lamp', id: 'L_ATS_ALM', x: 300, y: 710, color: 'yellow', label: '切换故障' },
      { kind: 'transfer', id: 'ATS', x: 460, y: 740, label: '手动投切' },
    ],
    inside: [
      { kind: 'terminals', id: 'TP_LV1', x: 158, y: 160, label: '主用输入' },
      { kind: 'terminals', id: 'TP_LV2', x: 442, y: 160, label: '备用输入' },
      { kind: 'minifuse', id: 'FS1', x: 158, y: 350, label: '主用采样保险' },
      { kind: 'minifuse', id: 'FS2', x: 442, y: 350, label: '备用采样保险' },
      { kind: 'terminals', id: 'TP_FS1', x: 158, y: 520, label: '主用采样端子' },
      { kind: 'terminals', id: 'TP_FS2', x: 442, y: 520, label: '备用采样端子' },
      { kind: 'terminals', id: 'TP_BUS', x: 300, y: 760, label: '双切输出' },
    ],
  },
  {
    cabinet: 'R',
    mimic: [],
    door: [
      { kind: 'lamp', id: 'L_RTU', x: 170, y: 110, color: 'green', label: '通信在线' },
      { kind: 'lamp', id: 'READY', x: 430, y: 110, color: 'green', label: '综合正常' },
      { kind: 'soe', id: 'SOE', x: 300, y: 390, label: '事件顺序记录' },
      { kind: 'phone', id: 'TEL_I', x: 170, y: 760, label: '问调度：一级贯通' },
      { kind: 'phone', id: 'TEL_II', x: 430, y: 760, label: '问调度：综合贯通' },
    ],
    inside: [],
  },
  hvIn('H4', 'HV_IN2', 'VP201', 'QF201'),
  hvOut('H5', 'QF201', 'HV_OUT2', 'QF202'),
  hvTr('H6', '2'),
  room('TR2', 'T2', 'TC2'),
  lvMain('L2', '2'),
  feeder('N1', '1', '空调'),
  feeder('N2', '2', '通信'),
  feeder('N3', '3', '直放站'),
];

export const panelOf = (cabinet: string): PanelLayout | undefined => PANELS.find((p) => p.cabinet === cabinet);
