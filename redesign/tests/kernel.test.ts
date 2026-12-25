import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Analysis, KernelAction, Phase, TrainingKernel } from '../src/kernel/contract.ts';
import { createTsKernel } from '../src/kernel/ts/index.ts';
import { fromWire, toWire } from '../src/kernel/wire.ts';
import { CAUSES, makeOverride } from '../src/station/faults.ts';
import { newQuestion, sessionRequest, type Question } from '../src/station/question.ts';

const fuse = (phases: string, striker: string) => makeOverride('FU103', 'blown', { phases, striker });
const open = (k: TrainingKernel, patch: Partial<Question>, assist: 'learn' | 'practice' | 'exam' = 'exam') =>
  k.createSession(sessionRequest(newQuestion('Q', patch), 'student', assist));
const teacher = (k: TrainingKernel, patch: Partial<Question>) => k.createSession(sessionRequest(newQuestion('Q', patch), 'teacher', 'learn'));

function run(k: TrainingKernel, id: string, ...actions: KernelAction[]) {
  for (const a of actions) {
    const r = k.dispatch(id, a);
    assert.ok(r.ok, `${JSON.stringify(a)} 被拒绝：${r.refusal?.message}`);
  }
  return k.getSnapshot(id);
}
function analysis(k: TrainingKernel, id: string): Analysis {
  const e = k.dispatch(id, { type: 'analyze' }).events.find((x) => x.type === 'analysis');
  assert.ok(e && e.type === 'analysis');
  return e.analysis;
}
const ln = (pointId: string, phase: Phase): KernelAction => ({ type: 'probe', red: { pointId, terminal: phase }, black: { pointId, terminal: 'N' } });
const three = (pointId: string): KernelAction[] => [ln(pointId, 'A'), ln(pointId, 'B'), ln(pointId, 'C')];

test('Dyn11 高压缺一相：低压一相正常、两相减半，两个半压相之间为 0', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  const s = run(k, id, ...three('TP_T1'));
  assert.deepEqual(s.evidence.map((e) => e.value), ['115 V', '231 V', '115 V']);
  const lines = run(k, id,
    { type: 'probe', red: { pointId: 'TP_T1', terminal: 'A' }, black: { pointId: 'TP_T1', terminal: 'B' } },
    { type: 'probe', red: { pointId: 'TP_T1', terminal: 'C' }, black: { pointId: 'TP_T1', terminal: 'A' } });
  assert.deepEqual(lines.evidence.slice(3).map((e) => e.value), ['346 V', '0 V']);
});

test('撞针没跳开：总进线电压表仍有 346 V，换到另一挡才看得到 0 V', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  assert.equal(k.getSnapshot(id).devices.M_TR!.reading!.value, 346);
  const s = run(k, id, { type: 'meterSelect', deviceId: 'M_TR', channel: 'Uca' });
  assert.equal(s.devices.M_TR!.reading!.value, 0);
});

test('三盏带电灯全亮、验电器三相都响，也不能说明熔断器完好', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') }, 'practice');
  let s = run(k, id, { type: 'look', deviceId: 'VP103' }, { type: 'look', deviceId: 'VP101' });
  assert.deepEqual(s.devices.VP103!.lamps, ['on', 'on', 'on']);
  assert.deepEqual(s.ink.FU103!.phases, ['lit', 'lit', 'lit'], '灯只算迹象，不算测过');
  // 分开变出负荷开关后，串回来的电压消失：线路缺相会露馅，熔断器问题则进线三相照旧
  s = run(k, id, { type: 'operate', deviceId: 'QF103', to: 'open' }, { type: 'look', deviceId: 'VP101' });
  assert.deepEqual(s.devices.VP101!.lamps, ['on', 'on', 'on']);
  const line = open(k, { fault: makeOverride('HV_IN', 'line_phase_loss', { phase: 'A' }) });
  assert.deepEqual(k.getSnapshot(line).devices.VP101!.lamps, ['on', 'on', 'on']);
  assert.deepEqual(run(k, line, { type: 'operate', deviceId: 'QF103', to: 'open' }).devices.VP101!.lamps, ['off', 'on', 'on']);
});

test('电源灯分得出缺相和停电', () => {
  const k = createTsKernel();
  assert.equal(k.getSnapshot(open(k, { fault: fuse('A', 'stuck') })).devices.L_I_OK!.lamp, 'blink');
  assert.equal(k.getSnapshot(open(k, { fault: fuse('A', 'trip') })).devices.L_I_OK!.lamp, 'off');
});

test('母线读数跟着供电的那一路走', () => {
  const k = createTsKernel();
  const onBackup = run(k, open(k, { fault: fuse('A', 'stuck') }), ln('TP_BUS', 'A'));
  assert.equal(onBackup.evidence[0]!.value, '226 V');
  // 合闸灯指着备用，母线却是主用的 231 V：指示错了
  const lying = createTsKernel();
  const s = run(lying, open(lying, { fault: makeOverride('ATS', 'aux_stuck') }), ln('TP_BUS', 'A'));
  assert.equal(s.devices.L_II_ON!.lamp, 'on');
  assert.equal(s.evidence[0]!.value, '231 V');
});

test('改一个条件，同一个故障的结果就不同', () => {
  const k = createTsKernel();
  const fault = fuse('C', 'stuck');
  const watchAll = k.getSnapshot(teacher(k, { fault })).truth!;
  assert.equal(watchAll.atsPosition, 'II');
  assert.equal(watchAll.loads.LD_NI2, 'ok');
  const watchA = k.getSnapshot(teacher(k, { fault, conditions: { sense: 'A' } })).truth!;
  assert.equal(watchA.atsPosition, 'I', '只看 A 相时，双切不知道 C 相熔断');
  assert.equal(watchA.loads.LD_NI2, 'low');
  const noBackup = k.getSnapshot(teacher(k, { fault: fuse('A', 'trip'), backupDead: true })).truth!;
  assert.deepEqual(new Set(Object.values(noBackup.loads)), new Set(['off']));
  assert.equal(analysis(k, teacher(k, { fault: fuse('A', 'trip') })).keyTests.length, 1);
  assert.equal(analysis(k, teacher(k, { fault })).keyTests.length, 2);
});

test('每个原因的每种表现都能用现有测点区分开', () => {
  const k = createTsKernel();
  for (const c of CAUSES) {
    for (const [i, v] of c.variants.entries()) {
      const a = analysis(k, teacher(k, { fault: v[0]! }));
      assert.equal(a.causeId, c.id);
      assert.deepEqual(a.indistinct, [], `${c.label} 第 ${i + 1} 种表现`);
      const out = new Set(a.keyTests.flatMap((t) => t.rulesOut));
      assert.equal(out.size, a.confusable.length, `${c.label}：关键证据应当排除全部其他原因`);
    }
  }
});

test('完整排查、隔离、更换、复电得满分', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  run(k, id, { type: 'look', deviceId: 'L_I_OK' }, ...three('TP_LV1'), ...three('TP_T1'), { type: 'look', deviceId: 'VP103' }, { type: 'look', deviceId: 'TEL_I' });
  assert.equal(k.dispatch(id, { type: 'repair', deviceId: 'FU103' }).refusal?.code, 'CONCLUDE_FIRST');
  run(k, id, { type: 'conclude', causeId: 'FU103:blown' });
  assert.equal(k.dispatch(id, { type: 'operate', deviceId: 'ES103', to: 'close' }).ok, false, '带电合接地必须被闭锁');
  run(k, id, { type: 'operate', deviceId: 'QF103', to: 'open' }, { type: 'operate', deviceId: 'ES103', to: 'close' }, { type: 'door', cabinetId: 'H3', open: true });
  assert.equal(run(k, id, { type: 'look', deviceId: 'FU103' }).devices.FU103!.inspect, 'A 相熔断');
  run(k, id, { type: 'repair', deviceId: 'FU103' });
  assert.equal(k.dispatch(id, { type: 'operate', deviceId: 'QF103', to: 'close' }).ok, false, '接地和柜门没恢复，不能合闸');
  run(k, id, { type: 'door', cabinetId: 'H3', open: false }, { type: 'operate', deviceId: 'ES103', to: 'open' }, { type: 'operate', deviceId: 'QF103', to: 'close' });
  assert.equal(k.getSnapshot(id).timers[0]?.label, '返回主用延时');
  assert.equal(run(k, id, { type: 'tick', ms: 10_000 }).devices.L_II_ON!.lamp, 'on', '延时没到不返回');
  run(k, id, { type: 'tick', ms: 25_000 });
  const s = run(k, id, { type: 'submit' });
  assert.equal(s.devices.L_I_ON!.lamp, 'on');
  assert.deepEqual(s.report!.items.map((i) => [i.id, i.got]), [['conclusion', 40], ['evidence', 30], ['safety', 15], ['restore', 15]]);
  assert.equal(s.report!.score, 100);
});

test('空卷 0 分；只猜对结论拿不到证据、安全和处置分', () => {
  const k = createTsKernel();
  assert.equal(run(k, open(k, { fault: fuse('A', 'stuck') }), { type: 'submit' }).report!.score, 0);
  const guess = run(k, open(k, { fault: fuse('A', 'stuck') }), { type: 'conclude', causeId: 'FU103:blown' }, { type: 'submit' }).report!;
  assert.equal(guess.correct, true);
  assert.equal(guess.score, 40);
  assert.equal(guess.unresolved.length, guess.suspectCount - 1);
});

test('重复同一次测量不重复记录，也不多得分', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  run(k, id, ln('TP_T1', 'A'), ln('TP_T1', 'A'), ln('TP_T1', 'A'));
  assert.equal(k.getSnapshot(id).evidence.length, 1);
});

test('安全规程：万用表碰 10 kV、不戴手套验电都记违规；未自检只拦不罚', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  const hv: KernelAction = { type: 'hvTest', pointId: 'TP_HV', phase: 'A' };
  assert.equal(k.dispatch(id, ln('TP_HV', 'A')).refusal?.violation, true);
  assert.equal(k.dispatch(id, hv).refusal?.code, 'NO_GLOVES');
  run(k, id, { type: 'gloves', on: true });
  assert.deepEqual([k.dispatch(id, hv).refusal?.code, k.getSnapshot(id).violations.length], ['DETECTOR_UNCHECKED', 2]);
  assert.equal(run(k, id, { type: 'detectorCheck' }, hv).evidence.at(-1)!.value, '有电');
  assert.equal(k.dispatch(id, { type: 'probe', red: { pointId: 'TP_T1', terminal: 'A' }, black: { pointId: 'TP_BUS', terminal: 'N' } }).refusal?.code, 'OUT_OF_REACH');
});

test('考核交卷前拿不到答案，也拿不到推理提示', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  const s = run(k, id, ...three('TP_LV1'));
  assert.deepEqual([s.truth, s.suspects, s.report], [null, null, null]);
  assert.ok(s.evidence.every((e) => e.rulesOut.length === 0));
  assert.equal(k.dispatch(id, { type: 'analyze' }).refusal?.code, 'FORBIDDEN');
  assert.equal(k.dispatch(id, { type: 'setOverrides', overrides: [] }).refusal?.code, 'FORBIDDEN');
  assert.ok(!JSON.stringify(s).includes('blown'));
});

test('学员的回路图测过才有颜色，母线颜色要等证据定下来', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') }, 'practice');
  assert.deepEqual(k.getSnapshot(id).ink, {});
  let s = run(k, id, ln('TP_LV1', 'A'));
  assert.deepEqual(s.ink.Q401, { phases: ['low', null, null], feed: 'I', note: '' });
  s = run(k, id, ln('TP_BUS', 'A'));
  assert.deepEqual([s.ink.ATS!.phases[0], s.ink.ATS!.feed], ['live', 'II']);
});

test('自投不自复：主用恢复后一直留在备用，改回自投自复才返回', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('ATS', 'hold_II') });
  let s = run(k, id, { type: 'tick', ms: 600_000 });
  assert.deepEqual([s.devices.L_I_OK!.lamp, s.devices.L_II_ON!.lamp], ['on', 'on']);
  s = run(k, id, { type: 'atsMode', mode: 'auto-return' }, { type: 'skipTimers' });
  assert.equal(s.devices.L_I_ON!.lamp, 'on');
});

test('线路故障：站内换件没有用，上报调度才算处置', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('HV_IN', 'line_dead') });
  run(k, id, { type: 'look', deviceId: 'VP101' }, { type: 'conclude', causeId: 'HV_IN:line_dead' });
  assert.equal(k.dispatch(id, { type: 'repair', deviceId: 'HV_IN' }).refusal?.code, 'NOT_LOCAL');
  assert.equal(run(k, id, { type: 'report', side: 'I' }, { type: 'submit' }).report!.score, 100);
});

test('改题之后，老师会话立即按新条件重算', () => {
  const k = createTsKernel();
  const id = teacher(k, {});
  assert.equal(k.getSnapshot(id).truth!.atsPosition, 'I');
  const s = run(k, id, { type: 'setOverrides', overrides: [fuse('A', 'trip')] });
  assert.equal(s.truth!.atsPosition, 'II');
  assert.deepEqual(s.truth!.rootDevices, ['FU103']);
});

test('经过字符串边界的内核与原内核逐字一致', () => {
  const direct = createTsKernel();
  const wire = fromWire(toWire(createTsKernel()));
  const actions: KernelAction[] = [...three('TP_LV1'), { type: 'look', deviceId: 'SOE' }, ln('TP_HV', 'A'), { type: 'conclude', causeId: 'Q401:tripped' }, { type: 'submit' }];
  const [a, b] = [direct, wire].map((k) => {
    const id = open(k, { fault: fuse('B', 'stuck') }, 'practice');
    return [...actions.map((x) => k.dispatch(id, x)), k.getSnapshot(id)];
  });
  assert.deepEqual(a, b);
});

const isolate: KernelAction[] = [
  { type: 'operate', deviceId: 'QF103', to: 'open' }, { type: 'operate', deviceId: 'ES103', to: 'close' }, { type: 'door', cabinetId: 'H3', open: true },
];
const restore: KernelAction[] = [
  { type: 'door', cabinetId: 'H3', open: false }, { type: 'operate', deviceId: 'ES103', to: 'open' }, { type: 'operate', deviceId: 'QF103', to: 'close' }, { type: 'skipTimers' },
];

test('修好之后再看指示只算复核，不补证据分', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') }, 'practice');
  const s = run(k, id, { type: 'conclude', causeId: 'FU103:blown' }, ...isolate, { type: 'repair', deviceId: 'FU103' }, ...restore, { type: 'look', deviceId: 'L_I_ON' });
  assert.ok(s.suspects!.every((x) => x.ruledOutBy === ''));
  const report = run(k, id, { type: 'submit' }).report!;
  assert.equal(report.items.find((i) => i.id === 'evidence')!.got, 0);
});

test('换错了还能接着查：再量一次就排除它，真正的原因仍在', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('C', 'stuck') }, 'practice');
  run(k, id, { type: 'conclude', causeId: 'Q401:pole_open' }, { type: 'operate', deviceId: 'Q401', to: 'open' }, { type: 'repair', deviceId: 'Q401' }, { type: 'operate', deviceId: 'Q401', to: 'close' });
  const s = run(k, id, ...three('TP_LV1'));
  assert.ok(s.suspects!.find((x) => x.causeId === 'Q401:pole_open')!.ruledOutBy);
  assert.equal(s.suspects!.find((x) => x.causeId === 'FU103:blown')!.ruledOutBy, '');
});

test('换错以后“还是老样子”也是证据', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('FS1', 'sense_blown', { phase: 'A' }) }, 'practice');
  run(k, id, { type: 'look', deviceId: 'L_I_OK' }, ...three('TP_LV1'), { type: 'conclude', causeId: 'FU103:blown' }, ...isolate, { type: 'repair', deviceId: 'FU103' }, ...restore);
  const s = run(k, id, { type: 'look', deviceId: 'L_I_OK' });
  assert.ok(s.suspects!.find((x) => x.causeId === 'FU103:blown')!.ruledOutBy);
});

test('开关动过以后，旧读数不和新读数拼在一起；没变的那一相重量也要记上', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('C', 'stuck') });
  run(k, id, ...three('TP_LV1'), { type: 'conclude', causeId: 'FU103:blown' }, ...isolate, { type: 'repair', deviceId: 'FU103' }, ...restore);
  const ink = (phase: Phase) => {
    const s = run(k, id, ln('TP_LV1', phase));
    return s.ink[s.evidence.at(-1)!.netId]!.phases;
  };
  assert.deepEqual(ink('B'), [null, 'live', null]);
  assert.deepEqual(ink('A'), ['live', 'live', null]);
});

test('自投不自复：手动投回主用再放回原位，也算恢复', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('ATS', 'hold_II') });
  const s = run(k, id, { type: 'look', deviceId: 'SA_ATS' }, { type: 'conclude', causeId: 'ATS:hold_II' }, { type: 'atsMode', mode: 'manual' }, { type: 'atsTransfer', to: 'I' }, { type: 'skipTimers' }, { type: 'atsMode', mode: 'auto-hold' }, { type: 'submit' });
  assert.equal(s.report!.restored, true);
});

test('机构卡在主用侧：延时走完、切换失败，版本号要变，界面才会刷新', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('ATS', 'jam_I') }, 'practice');
  const before = run(k, id, { type: 'operate', deviceId: 'Q401', to: 'open' }).version;
  const s = run(k, id, { type: 'tick', ms: 5200 });
  assert.equal(s.devices.L_ATS_ALM!.lamp, 'on');
  assert.ok(s.version > before);
});

test('处置分：开关要回到原位，乱报调度扣分，重复检修同一台不重复扣', () => {
  const restoreItem = (s: ReturnType<typeof run>) => s.report!.items.find((i) => i.id === 'restore')!;
  const k = createTsKernel();
  const left = open(k, { fault: makeOverride('QF102', 'tripped') });
  assert.equal(restoreItem(run(k, left, { type: 'look', deviceId: 'QF102' }, { type: 'conclude', causeId: 'QF102:tripped' }, { type: 'submit' })).got, 0);
  const twice = open(k, { fault: fuse('A', 'stuck') });
  assert.equal(restoreItem(run(k, twice, { type: 'look', deviceId: 'L_I_OK' }, { type: 'conclude', causeId: 'FU103:blown' }, ...isolate, { type: 'repair', deviceId: 'FU103' }, { type: 'repair', deviceId: 'FU103' }, ...restore, { type: 'submit' })).got, 15);
  const both = open(k, { fault: makeOverride('HV_IN', 'line_dead') });
  assert.equal(restoreItem(run(k, both, { type: 'look', deviceId: 'TEL_I' }, { type: 'conclude', causeId: 'HV_IN:line_dead' }, { type: 'report', side: 'II' }, { type: 'report', side: 'I' }, { type: 'submit' })).got, 8);
});

test('接错的取值当场抛出，会话不受影响', () => {
  const k = createTsKernel();
  const id = open(k, { fault: fuse('A', 'stuck') });
  assert.throws(() => k.dispatch(id, { type: 'meterSelect', deviceId: 'M_TR', channel: 'Uxx' as 'Uab' }), RangeError);
  assert.equal(k.getSnapshot(id).devices.M_TR!.reading!.channel, 'Uab');
});

test('采样保险带电不能更换，分开本侧总进线后才行', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('FS1', 'sense_blown', { phase: 'B' }) });
  run(k, id, { type: 'conclude', causeId: 'FS1:sense_blown' });
  const refused = k.dispatch(id, { type: 'repair', deviceId: 'FS1' });
  assert.equal(refused.refusal?.code, 'ENERGIZED');
  const s = run(k, id, { type: 'operate', deviceId: 'Q401', to: 'open' }, { type: 'repair', deviceId: 'FS1' }, { type: 'operate', deviceId: 'Q401', to: 'close' }, { type: 'skipTimers' }, { type: 'submit' });
  assert.equal(s.truth!.atsPosition, 'I');
  assert.equal(s.report!.restored, true);
});

test('撞针没弹出时能合闸；弹出时要先换熔断器', () => {
  const k = createTsKernel();
  const close: KernelAction = { type: 'operate', deviceId: 'QF103', to: 'close' };
  const stuck = open(k, { fault: fuse('A', 'stuck') });
  run(k, stuck, { type: 'operate', deviceId: 'QF103', to: 'open' }, close);
  assert.equal(k.dispatch(open(k, { fault: fuse('A', 'trip') }), close).refusal?.code, 'FUSE_STRIKER');
});

test('考核交卷前，界面拿不到“跳闸”和“修对了没有”', () => {
  const k = createTsKernel();
  const id = open(k, { fault: makeOverride('QF103', 'tripped') });
  assert.equal(k.getSnapshot(id).devices.QF103!.position, 'open');
  run(k, id, { type: 'conclude', causeId: 'FU103:blown' }, ...isolate.slice(1));
  assert.deepEqual(k.dispatch(id, { type: 'repair', deviceId: 'FU103' }).events, [{ type: 'repaired', deviceId: 'FU103' }]);
});

test('缺哪一相都一样：欠压定值的每个选项都不踩在半压上', () => {
  const k = createTsKernel();
  for (const uvPct of ['85', '70', '40']) {
    const seen = ['A', 'B', 'C'].map((p) => k.getSnapshot(teacher(k, { fault: fuse(p, 'stuck'), conditions: { mode: 'auto-return', sense: '3ph', uvPct } })).truth!.atsPosition);
    assert.equal(new Set(seen).size, 1, `${uvPct}%：${seen}`);
  }
});
