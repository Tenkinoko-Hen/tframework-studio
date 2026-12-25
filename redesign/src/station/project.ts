import type { StationModel } from '../kernel/contract.ts';
import { makeOverride } from './faults.ts';
import { newQuestion, type Question } from './question.ts';
import { STATION } from './station.ts';

/** 一个工程：一座站加若干道题。导出的 ModulePack 就是它。 */
export interface Project {
  id: string;
  name: string;
  version: string;
  station: StationModel;
  questions: Question[];
}

export function createProject(): Project {
  return {
    id: 'RAIL-BOXSUB-DUAL',
    name: '铁路电力远动箱变故障排查',
    version: '3.0',
    station: STATION,
    questions: [
      newQuestion('Q01', {
        title: '负载有电，双切却在备用侧',
        ticket: '调度来电：综合正常灯灭了，但通信、直放站和空调都没有断电。到场看到双切柜的备用合闸灯亮着。请查清主用侧为什么没有供电。',
        fault: makeOverride('FU103', 'blown', { phases: 'C', striker: 'stuck' }),
        hints: [
          '备用合闸灯只说明触头在备用侧。先看主用电源灯：它是灭了，还是在闪？',
          '在双切柜里量主用输入端子，三相都要量。只量一相或只看电压表的一挡，可能会误判。',
          '一相正常、两相大约减半，说明变压器高压侧缺了一相。是本站熔断器，还是上游线路？',
          '断开的那一相会串回一部分电压，带电灯照样可能亮，所以灯分不出缺相。问一下调度，线路本身是否正常。',
        ],
        explanation:
          '一级贯通侧高压熔断器 C 相熔断，撞针没有顶开负荷开关，变压器缺相运行。Dyn11 变压器此时低压侧一相正常、两相减半，双切判断主用异常，投到了备用。断开的那一相会从变压器绕组串回约一半电压，带电灯因此全亮；总进线电压表在 Uab 挡也有 346 V。',
      }),
      newQuestion('Q02', {
        title: '主用灯亮着，双切为什么不回来',
        ticket: '昨夜一级贯通线路短时停电，已经恢复。今早巡视发现双切仍在备用侧。请判断要不要修，怎么恢复。',
        fault: makeOverride('ATS', 'hold_II'),
        conditions: { sense: '3ph', uvPct: '85' },
        hints: ['主用电源灯亮着，说明控制器认为主用正常。那它为什么不切回来？', '看一眼工作方式开关。'],
        explanation: '双切设在自投不自复：主用恢复后，按设置留在备用侧，等人来切回。这不是故障，不需要换任何东西。',
      }),
      newQuestion('Q03', {
        title: '只有双切说主用没电',
        ticket: '双切投到了备用侧，主用电源灯在闪，但调度的综合正常灯没有灭。请查清是谁判断错了。',
        fault: makeOverride('FS1', 'sense_blown', { phase: 'A' }),
        hints: ['综合正常灯看的是主用输入端子，双切控制器看的是采样端子。两处各量一次。'],
        explanation: '主用采样保险 A 相熔断。输入端子三相正常，控制器采样端子缺一相，于是误判主用异常。问题在双切自己，不在上游。',
      }),
    ],
  };
}

export type { Question };
