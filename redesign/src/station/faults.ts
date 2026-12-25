import type { Cause, OverrideRow, Params } from '../kernel/contract.ts';
import { deviceName, twinOf } from './station.ts';

/** 老师在设备上能设的故障。用老师的话写，不用逻辑 0/1。 */
export interface FaultParam {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface FaultOption {
  code: string;
  label: string;
  /** 现场会怎样，一句话 */
  effect: string;
  value: 0 | 1;
  remedy: Cause['remedy'];
  params?: FaultParam[];
  defaults?: Params;
  /** 作为“可能的原因”出现时的说法 */
  cause: string;
}

const phase: FaultParam = {
  key: 'phase',
  label: '哪一相',
  options: [
    { value: 'A', label: 'A 相' },
    { value: 'B', label: 'B 相' },
    { value: 'C', label: 'C 相' },
  ],
};

const primary: Record<string, FaultOption[]> = {
  HV_IN: [
    { code: 'line_dead', label: '线路停电', effect: '来电侧三相都没有电。', value: 0, remedy: 'report', cause: '线路停电' },
    { code: 'line_phase_loss', label: '线路缺一相', effect: '来电侧断了一相，断口下方会串回约一半电压。', value: 0, remedy: 'report', params: [phase], defaults: { phase: 'A' }, cause: '线路缺一相' },
  ],
  QF101: [{ code: 'tripped', label: '开关分闸', effect: '开关停在分位，下游失电。', value: 0, remedy: 'operate', cause: '进线负荷开关分闸' }],
  QF102: [{ code: 'tripped', label: '开关分闸', effect: '去下一座箱变的线路失电，本站不受影响。', value: 0, remedy: 'operate', cause: '出线负荷开关分闸' }],
  QF103: [{ code: 'tripped', label: '开关分闸', effect: '开关停在分位，变压器失电。', value: 0, remedy: 'operate', cause: '变出负荷开关分闸（熔断器完好）' }],
  FU103: [
    {
      code: 'blown',
      label: '熔断器熔断',
      effect: '撞针弹出会联跳负荷开关；没有联跳时变压器缺相运行。',
      value: 0,
      remedy: 'repair',
      params: [
        { key: 'phases', label: '熔断的相', options: [...phase.options, { value: 'ABC', label: '三相' }] },
        { key: 'striker', label: '撞针联跳', options: [{ value: 'trip', label: '正常跳开' }, { value: 'stuck', label: '没有跳开' }] },
      ],
      defaults: { phases: 'A', striker: 'stuck' },
      cause: '高压熔断器熔断',
    },
  ],
  T1: [{ code: 'overtemp', label: '超温跳闸', effect: '温控器动作，跳开变出负荷开关。', value: 0, remedy: 'repair', cause: '变压器超温跳闸' }],
  Q401: [
    { code: 'tripped', label: '断路器跳闸', effect: '断路器脱扣，上口有电、下口没电。', value: 0, remedy: 'operate', cause: '低压总进线断路器跳闸' },
    { code: 'pole_open', label: '一相触头不通', effect: '手柄在合位，但有一相没有接通。', value: 0, remedy: 'repair', params: [phase], defaults: { phase: 'B' }, cause: '低压总进线断路器一相触头不通' },
  ],
  FS1: [{ code: 'sense_blown', label: '采样保险熔断', effect: '电源正常，控制器却以为它没电。', value: 0, remedy: 'repair', params: [phase], defaults: { phase: 'A' }, cause: '采样保险熔断' }],
};

const shared: Record<string, FaultOption[]> = {
  ATS: [
    { code: 'jam_II', label: '机构卡在备用侧', effect: '主用恢复后切不回来，报切换故障。', value: 0, remedy: 'repair', cause: '双切机构卡在备用侧' },
    { code: 'hold_II', label: '自投不自复，没切回', effect: '主用停过电，恢复后双切按设置留在备用侧。', value: 1, remedy: 'operate', cause: '主用已恢复，双切设在自投不自复' },
    { code: 'manual_II', label: '手动投在备用侧', effect: '有人改成手动并投到备用，没有复位。', value: 1, remedy: 'operate', cause: '双切被手动投在备用侧' },
    { code: 'aux_stuck', label: '位置指示错误', effect: '实际仍由主用供电，合闸灯却指着备用。', value: 1, remedy: 'repair', cause: '双切位置触点错误，实际仍在主用侧' },
    { code: 'jam_I', label: '机构卡在主用侧', effect: '平时看不出来，主用一停负载就跟着断电。', value: 0, remedy: 'repair', cause: '双切机构卡在主用侧' },
  ],
  QF_NI1: [{ code: 'tripped', label: '断路器跳闸', effect: '只有空调停电。', value: 0, remedy: 'operate', cause: '空调馈线断路器跳闸' }],
  QF_NI2: [{ code: 'tripped', label: '断路器跳闸', effect: '只有通信设备停电。', value: 0, remedy: 'operate', cause: '通信馈线断路器跳闸' }],
  QF_NI3: [{ code: 'tripped', label: '断路器跳闸', effect: '只有直放站停电。', value: 0, remedy: 'operate', cause: '直放站馈线断路器跳闸' }],
  RTU: [{ code: 'offline', label: '通信中断', effect: '一次设备正常，调度收不到这座箱变的信号。', value: 0, remedy: 'repair', cause: '远动终端通信中断' }],
};

const mirror = Object.fromEntries(Object.entries(primary).map(([id, options]) => [twinOf(id)!, options]));

export const FAULTS: Record<string, FaultOption[]> = { ...primary, ...mirror, ...shared };

export const faultOption = (deviceId: string, code: string): FaultOption | undefined =>
  FAULTS[deviceId]?.find((f) => f.code === code);

export function makeOverride(deviceId: string, code: string, params: Params = {}, faultId = 'Q'): OverrideRow {
  const option = faultOption(deviceId, code);
  return {
    faultId,
    targetId: deviceId,
    value: option?.value ?? 0,
    faultCode: code,
    paramNote: '',
    params: { ...option?.defaults, ...params },
  };
}

/** 双切装置的已知条件：不是故障，但会改变同一个故障的结果 */
export const ATS_CONDITIONS: FaultParam[] = [
  { key: 'mode', label: '工作方式', options: [{ value: 'auto-return', label: '自投自复' }, { value: 'auto-hold', label: '自投不自复' }] },
  { key: 'sense', label: '失压判断', options: [{ value: '3ph', label: '三相都看' }, { value: 'A', label: '只看 A 相' }] },
  { key: 'uvPct', label: '欠压定值', options: [{ value: '85', label: '85%' }, { value: '70', label: '70%' }, { value: '40', label: '40%' }] },
];

export const makeCondition = (params: Params, faultId = 'Q'): OverrideRow => ({
  faultId,
  targetId: 'ATS',
  value: 1,
  faultCode: 'set',
  paramNote: '',
  params,
});

/** 同一个原因可能有多种具体表现（哪一相、撞针有没有联跳），学员不需要再细分。 */
function variantsOf(deviceId: string, option: FaultOption): OverrideRow[][] {
  let sets: Params[] = [{}];
  for (const p of option.params ?? []) {
    sets = sets.flatMap((s) => p.options.map((o) => ({ ...s, [p.key]: o.value })));
  }
  return sets.map((params) => [makeOverride(deviceId, option.code, params)]);
}

export const CAUSES: Cause[] = Object.entries(FAULTS).flatMap(([deviceId, options]) =>
  options.map((option) => {
    const name = deviceName(deviceId);
    const side = name.match(/^(一级贯通|综合贯通)/)?.[1];
    const input = name.match(/^(主用|备用)/)?.[1];
    return {
      id: `${deviceId}:${option.code}`,
      label: side ? `${side}：${option.cause}` : input ? `双切${input}${option.cause}` : option.cause,
      deviceId,
      remedy: option.remedy,
      variants: variantsOf(deviceId, option),
    };
  }),
);
