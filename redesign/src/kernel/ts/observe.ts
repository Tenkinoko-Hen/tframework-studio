import type { Phase, Side, Terminal, TerminalRef } from '../contract.ts';
import { abs, sub, ZERO, type C } from './phasor.ts';
import { phaseIndex, phaseVoltage, type Graph } from './network.ts';
import { VPIS_ON, type Plant } from './plant.ts';

/**
 * 观察。同一套函数既产生学员看到的读数，也用来计算“换一个原因会看到什么”，
 * 所以判题和现场永远用同一个物理结果。
 */

export const LAMP_TEXT = { on: '亮', blink: '闪', dim: '暗', off: '灭' } as const;
export const POSITION_TEXT = { closed: '合位', open: '分位', tripped: '分位（跳闸）' } as const;
export const MODE_TEXT = { 'auto-return': '自投自复', 'auto-hold': '自投不自复', manual: '手动' } as const;

/** 开关只分得出合和分：跳闸还是人为分闸，手柄上看不出来，要看事件记录 */
const switchText = (p: 'closed' | 'open' | 'tripped') => (p === 'closed' ? '合位' : '分位');

export function lookValue(plant: Plant, id: string): string | null {
  const v = plant.view(id);
  if (!v) return null;
  if (v.position) return switchText(v.position);
  if (v.lamps) return v.lamps.map((l) => LAMP_TEXT[l]).join(' ');
  if (v.flag !== undefined) return v.flag ? '已翻出' : '未翻出';
  if (v.mode) return MODE_TEXT[v.mode];
  if (v.reading) return `${v.reading.value} ${v.reading.unit}${v.lamp === 'on' ? '，超温报警' : ''}`;
  if (v.lamp) return LAMP_TEXT[v.lamp];
  if (v.inspect !== undefined) return v.inspect;
  return null;
}

const terminalVoltage = (plant: Plant, ref: TerminalRef): C =>
  ref.terminal === 'N' ? ZERO : plant.conductor(ref.pointId).v[phaseIndex(ref.terminal)];

export const probeVolts = (plant: Plant, red: TerminalRef, black: TerminalRef): number =>
  Math.round(abs(sub(terminalVoltage(plant, red), terminalVoltage(plant, black))));

export const hvPresent = (plant: Plant, pointId: string, phase: Phase): boolean =>
  phaseVoltage(plant.conductor(pointId), phaseIndex(phase)) / (10_000 / Math.sqrt(3)) >= VPIS_ON;

const PHASE_LIST: Phase[] = ['A', 'B', 'C'];

/** 出题分析用的观察项：柜面一处看一眼，或一个测点测完三相，各算一条 */
export interface TestDef {
  id: string;
  deviceId: string;
  label: string;
  /** 越小越省事，用来在同样有效的证据里挑更自然的那条 */
  cost: number;
  read(plant: Plant): string;
}

export function buildTests(graph: Graph, name: (id: string) => string): TestDef[] {
  const tests: TestDef[] = [];
  for (const c of graph.station.components) {
    if (c.category === 'testpoint') {
      const hv = c.zone === 'hv';
      tests.push({
        id: `${hv ? 'hv' : 'probe'}:${c.id}`,
        deviceId: c.id,
        label: `${name(c.id)}${hv ? '验电' : '测三相电压'}`,
        cost: hv ? 6 : 3,
        read: (plant) =>
          hv
            ? PHASE_LIST.map((p) => (hvPresent(plant, c.id, p) ? '有电' : '无电')).join(' ')
            : `${PHASE_LIST.map((p) => probeVolts(plant, { pointId: c.id, terminal: p }, { pointId: c.id, terminal: 'N' })).join(' / ')} V`,
      });
    } else if (['lamp', 'meter', 'switch', 'control'].includes(c.category) && !c.params.earth && c.id !== 'RTU') {
      tests.push({
        id: `look:${c.id}`,
        deviceId: c.id,
        label: name(c.id),
        cost: c.valueType === 'soe' ? 4 : c.valueType === 'line' ? 2 : 1,
        read: (plant) => lookValue(plant, c.id) ?? '',
      });
    }
  }
  return tests;
}

export interface Headline {
  loads: 'ok' | 'low' | 'off' | 'partial';
  ats: Side | 'O';
  rtuOnline: boolean;
  /** 分支各自的状态，区分“只有通信停电”和“只有空调停电” */
  detail: string;
}

/** 学员到场第一眼：负载有没有电、双切指着哪一侧、调度还收不收得到信号 */
export function headline(plant: Plant, graph: Graph): Headline {
  const loads = graph.station.components.filter((c) => c.category === 'load').map((c) => plant.loadState(c.id));
  const all = (s: string) => loads.every((l) => l === s);
  return {
    loads: all('ok') ? 'ok' : all('off') ? 'off' : loads.includes('low') ? 'low' : 'partial',
    ats: plant.indicatedPosition,
    rtuOnline: !plant.has('offline'),
    detail: loads.join(','),
  };
}

export const terminalText = (t: Terminal): string => (t === 'N' ? 'N' : `${t} 相`);
