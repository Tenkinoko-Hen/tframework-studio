import type { AtsMode, DeviceView, LampState } from '../kernel/index.ts';
import { FAULTS } from '../station/faults.ts';
import { component, CONNECTIONS, deviceName } from '../station/station.ts';

const LAMP: Record<LampState, string> = { on: '亮', blink: '闪', dim: '暗', off: '灭' };
export const MODE: Record<AtsMode, string> = { 'auto-return': '自投自复', 'auto-hold': '自投不自复', manual: '手动' };
export const ASSIST = { learn: '学习', practice: '练习', exam: '考核' } as const;

/** 柜面上这一刻看得到的内容 */
export function viewText(v: DeviceView | undefined): string {
  if (!v) return '';
  if (v.position) return v.position === 'closed' ? '合位' : '分位';
  if (v.lamps) return v.lamps.map((l, p) => `${'ABC'[p]} ${LAMP[l]}`).join('，');
  if (v.flag !== undefined) return v.flag ? '已翻出' : '未翻出';
  if (v.mode) return MODE[v.mode];
  if (v.reading) return `${v.reading.channel ? `${v.reading.channel} ` : ''}${v.reading.value} ${v.reading.unit}${v.lamp === 'on' ? '，超温报警' : ''}`;
  if (v.lamp) return LAMP[v.lamp];
  return v.id === 'SOE' ? soeCount(v.inspect ?? '') : (v.inspect ?? '');
}

/** 内核把事件记录拼成一整串，里面是设备编号；给人看只说条数 */
const soeCount = (value: string): string => (!value || value === '无事件' ? '没有事件' : `${value.split('；').length} 条事件`);
export const evidenceValue = (testId: string, value: string): string => (testId === 'look:SOE' ? soeCount(value) : value);

/** 点到了却没有指示可看的设备，告诉学员该去看哪里，免得以为没点中 */
export function noViewText(id: string): string {
  if (id === 'ATS') return '看电源灯和合闸灯。工作方式打到手动，才能手动投切。';
  switch (component(id)?.category) {
    case 'protection': return '外观看不出通断，要用万用表量。';
    case 'transformer': return '外观看不出好坏。看绕组温度，或量低压侧电压。';
    case 'power': return '线路在站外。看进线带电显示，或到 RTU 远动柜问调度。';
    case 'load': return '看这面柜的运行灯，或量馈线端子。';
    case 'testpoint': return component(id)?.zone === 'hv' ? '用验电器逐相验。' : '用万用表量。';
    default: return '';
  }
}

/**
 * 证据编号 → 人话。形如 look:M_TR:Uab、probe:TP_LV1:A-N、probe:TP_LV1、hv:TP_HV。
 * 不用内核给的 label：那里没有写是哪一路，两侧同名的设备在记录里分不开。
 */
export function testLabel(testId: string): string {
  const [kind = '', target = '', detail] = testId.split(':');
  if (target.includes('~')) return target.split('~').map((t) => t.split('.')).map(([id = '', terminal]) => `${deviceName(id)} ${terminal}`).join(' 对 ');
  const name = deviceName(target);
  if (kind === 'probe') return detail ? `${name} ${detail.replace('-', '–')}` : `${name}，三相都量`;
  if (kind === 'hv') return detail ? `${name} ${detail} 相验电` : `${name}，逐相验电`;
  return detail ? `${name} ${detail}` : name;
}

export const testDevice = (testId: string): string => testId.split(':')[1]?.split(/[.~]/)[0] ?? '';

/**
 * 指示灯、电表和测点本身不设故障。点到它们时，顺着接线往上找到最近的、能设故障的设备，
 * 老师点“电压表”就能直接落到让这块表变化的那台设备。
 */
export function faultHost(id: string): string | null {
  const signal = String(component(id)?.params.signal ?? '');
  const [kind, target = ''] = signal.split(':');
  if (kind === 'ats') return 'ATS';
  if (kind === 'rtu' || kind === 'rule') return 'RTU';
  let at: string | undefined = component(target) ? target : id;
  for (let guard = 0; at && guard < 12; guard++) {
    if (FAULTS[at]) return at;
    at = CONNECTIONS.find((c) => c.to === at)?.from;
  }
  return null;
}

/** 灯和工作方式的事件本身就说清了是谁，不再重复名字 */
export const soeText = (e: { deviceId: string; text: string }): string =>
  /^(L_|SA_)/.test(e.deviceId) ? e.text : `${deviceName(e.deviceId)} ${e.text}`;

export const seconds = (ms: number): string => `${Math.ceil(ms / 1000)} 秒`;

export function buttonKeys(run: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: run,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      run();
    },
  } as const;
}
