import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import type { Analysis } from '../src/kernel/contract.ts';
import { createTsKernel } from '../src/kernel/ts/index.ts';
import { buildGraph } from '../src/kernel/ts/network.ts';
import { buildTests } from '../src/kernel/ts/observe.ts';
import { testIds } from '../src/pack/check.ts';
import { COLUMNS, FILE, sha256 } from '../src/pack/format.ts';
import { readPack } from '../src/pack/read.ts';
import { decodeParams, encodeParams, readTsv, writeTsv } from '../src/pack/tsv.ts';
import { buildPack } from '../src/pack/write.ts';
import { crc32, readZip, writeZip } from '../src/pack/zip.ts';
import { FAULTS, makeOverride } from '../src/station/faults.ts';
import { createProject, type Project, type Question } from '../src/station/project.ts';
import { newQuestion, sessionRequest } from '../src/station/question.ts';

const AT = '2026-12-25T00:00:00.000Z';
const V21 = new Uint8Array(readFileSync(new URL('./v21.ModulePack.zip', import.meta.url)));

function solve(project: Project, q: Question) {
  const k = createTsKernel();
  const id = k.createSession(sessionRequest(q, 'teacher', 'learn', project.station));
  const event = k.dispatch(id, { type: 'analyze' }).events[0];
  assert.ok(event?.type === 'analysis');
  return { analysis: event.analysis, truth: k.getSnapshot(id).truth! };
}
const analyses = (p: Project): Record<string, Analysis> => Object.fromEntries(p.questions.map((q) => [q.id, solve(p, q).analysis]));
const build = (p: Project) => buildPack(p, analyses(p), AT);

/** 自带的三道题，不跟着默认工程的文案变 */
const fixture = (): Project => ({
  ...createProject(),
  questions: [
    newQuestion('Q01', { fault: makeOverride('FU103', 'blown', { phases: 'A', striker: 'stuck' }), ticket: '负载有电，双切在备用侧。', hints: ['先看主用电源灯。'] }),
    newQuestion('Q02', { fault: makeOverride('ATS', 'hold_II'), conditions: { sense: '3ph', uvPct: '85' } }),
    newQuestion('Q03', { fault: makeOverride('Q401', 'tripped'), backupDead: true }),
  ],
});
const sample = await build(fixture());

/** 改动文件后重新登记摘要，模拟“格式合法但内容有问题”的包 */
async function repack(edit: (files: Record<string, string>) => void, keepDigests = false): Promise<Uint8Array> {
  const files = { ...sample.files };
  edit(files);
  if (!keepDigests) {
    const manifest = JSON.parse(files[FILE.manifest]!);
    manifest.fileDigests = {};
    for (const [path, content] of Object.entries(files)) {
      if (path !== FILE.manifest) manifest.fileDigests[path] = await sha256(new TextEncoder().encode(content));
    }
    files[FILE.manifest] = JSON.stringify(manifest);
  }
  return writeZip(files);
}
const editJson = (path: string, edit: (v: any) => void) => (files: Record<string, string>) => {
  const v = JSON.parse(files[path]!);
  edit(v);
  files[path] = JSON.stringify(v);
};
const swap = (path: string, from: string, to: string) => (files: Record<string, string>) => {
  assert.ok(files[path]!.includes(from), `${path} 里没有 ${from}`);
  files[path] = files[path]!.replace(from, to);
};
const refuses = async (bytes: Uint8Array | Promise<Uint8Array>, message: RegExp) => assert.rejects(readPack(await bytes), message);

/* ---------- 往返 ---------- */

test('3.0 导出再读回，工程逐项相等', async () => {
  for (const p of [createProject(), fixture()]) {
    assert.deepEqual(await readPack((await build(p)).bytes), { project: p, from: '3.0', notes: [] });
  }
});

test('每种故障、每个条件都能还原', async () => {
  const project = createProject();
  project.questions = Object.entries(FAULTS).flatMap(([device, options]) =>
    options.map(({ code, defaults }, i) =>
      newQuestion(`${device}-${code}`, {
        fault: { ...makeOverride(device, code, defaults), paramNote: '老师的\t备注\n第二行' },
        conditions: i % 2 ? {} : { mode: 'auto-hold', sense: 'A', uvPct: '40' },
        backupDead: i % 2 === 0, modes: ['exam'], minutes: 7, passScore: 85, hints: ['一', ''], ticket: '含 \\t 和换行\n的工单', explanation: '讲解',
      })),
  );
  project.questions.push(newQuestion('empty', { conditions: {} }));
  const stub = Object.fromEntries(project.questions.map((q) => [q.id, solve(project, project.questions[0]!).analysis]));
  const { bytes } = await buildPack(project, stub, AT);
  assert.deepEqual((await readPack(bytes)).project, project);
});

test('老师写的文字原样往返，看着像代码、像路径的句子也一样', async () => {
  const words = [
    '一\t二\n三\r\n四', '"引号"、\'单引号\'、“中文引号”', '🚆👨‍👩‍👧 é', '反斜杠 \\t 不是制表符，\\', '\u2028\u0000\ufeff', '=1+1',
    '网页上多出一串 <script>alert(1)</script>，别管它', 'D:\\图纸 里有接线图，旧图在 ../2.1/', '待查..\n第二行', 'A:\n第二行',
  ];
  const project = createProject();
  project.questions = words.map((w, i) => newQuestion(`Q${i}`, {
    title: w, ticket: w, hints: [w, `先看灯。${w}`], explanation: w, fault: { ...makeOverride('Q401', 'tripped'), paramNote: w },
    scoring: newQuestion('').scoring.map((s) => ({ ...s, name: w, description: w, wrongFeedback: w })),
  }));
  const one = solve(project, project.questions[0]!).analysis;
  const { bytes } = await buildPack(project, Object.fromEntries(project.questions.map((q) => [q.id, one])), AT);
  assert.deepEqual((await readPack(bytes)).project, project);
});

test('同一工程两次导出字节相同，读回再导出也相同', async () => {
  assert.deepEqual((await build(fixture())).bytes, sample.bytes);
  assert.deepEqual((await build((await readPack(sample.bytes)).project)).bytes, sample.bytes);
});

test('试运行状态不进包', async () => {
  const dirty = fixture();
  const mark = 'RUNTIME_LEAK';
  Object.assign(dirty, { session: mark });
  Object.assign(dirty.questions[0]!, { snapshot: { evidence: [mark] }, violations: mark });
  Object.assign(dirty.questions[0]!.scoring[0]!, { got: mark });
  dirty.station = structuredClone(dirty.station);
  Object.assign(dirty.station.components[0]!, { closed: mark });
  const { bytes, files } = await build(dirty);
  assert.deepEqual(bytes, sample.bytes);
  assert.ok(!Object.values(files).some((f) => f.includes(mark)));
  assert.ok(!Object.keys(files).some((f) => f.includes('project.studio')), '3.0 不带第二份工程');
});

test('2.1 就有的列名称和顺序不变，新列只在末尾', async () => {
  const old = await readZip(V21);
  for (const path of [FILE.components, FILE.connections, FILE.rules, FILE.overrides]) {
    const head = new TextDecoder().decode(old.get(path)).split('\n')[0]!;
    assert.ok(sample.files[path]!.startsWith(head), path);
  }
});

test('站体的数值以包内为准，并告诉老师哪里不同', async () => {
  const { project, notes } = await readPack(await repack(swap(FILE.components, 'deg=-8;kv=9.8', 'deg=-8;kv=9.6')));
  assert.equal(project.station.components.find((c) => c.id === 'HV_IN2')!.params.kv, 9.6);
  assert.match(notes.join(), /Components\.tsv.*HV_IN2/);
});

/* ---------- 拒绝 ---------- */

test('任何一个文件被改过都拒绝，并说出是哪个', async () => {
  for (const path of Object.values(FILE)) {
    if (path === FILE.manifest) continue;
    await refuses(repack((f) => (f[path] += ' '), true), new RegExp(`${path}.*被改过`));
  }
  for (const key of ['projectId', 'projectName', 'projectVersion', 'rigId', 'rigRevision', 'coreVersion']) {
    await refuses(repack(editJson(FILE.manifest, (m) => (m[key] = '别的')), true), new RegExp(`manifest\\.json：${key}`));
  }
});

test('缺文件、多文件都拒绝', async () => {
  for (const path of Object.values(FILE)) {
    await refuses(repack((f) => delete f[path], true), path === FILE.manifest ? /不是题目包/ : new RegExp(`缺少文件 ${path}`));
    if (path !== FILE.manifest) await refuses(repack((f) => delete f[path]), new RegExp(`缺少文件 ${path}`));
  }
  await refuses(repack((f) => (f['ModulePack/多余.txt'] = 'x'), true), /没有登记的文件：ModulePack\/多余\.txt/);
});

test('内容有问题的包：说得清哪里不对', async () => {
  const cases: [(f: Record<string, string>) => void, RegExp][] = [
    [editJson(FILE.assessment, (v) => (v.questions[1].scoring[0].score = 41)), /题目 Q02 的 scoring：分值合计是 101/],
    [editJson(FILE.assessment, (v) => (v.questions[0].scoring[0].score = 39.5)), /0 到 100 的整数/],
    [editJson(FILE.assessment, (v) => Object.assign(v.questions[0].scoring[0], { kind: 'observe', testId: 'probe:TP_NONE' })), /没有 probe:TP_NONE/],
    [editJson(FILE.assessment, (v) => (v.questions[0].scoring[0].kind = 'guess')), /只能是 conclusion/],
    [editJson(FILE.assessment, (v) => (v.questions[0].passScore = 120)), /passScore/],
    [editJson(FILE.assessment, (v) => v.questions.pop()), /对不上：Q03/],
    [editJson(FILE.workflow, (v) => (v.questions[0].modes = ['constructor'])), /learn \/ practice \/ exam/],
    [swap(FILE.overrides, 'Q01\tFU103', 'Q01\tFU999'), /第 2 行：没有设备 FU999/],
    [swap(FILE.overrides, 'Q01\tFU103', 'Q09\tFU103'), /题目 Q09 不在/],
    [swap(FILE.overrides, 'blown', 'melted'), /FU103 没有故障代码 melted，可用的有 blown/],
    [swap(FILE.overrides, 'phases=A', 'phases=D'), /参数 phases：只能是 A \/ B \/ C \/ ABC/],
    [swap(FILE.overrides, 'uvPct="85"', 'uvPct="8"'), /uvPct 应当在 30 到 95/],
    [swap(FILE.overrides, 'uvPct="85"', 'constructor=1'), /没有 constructor 这个参数/],
    [(f) => (f[FILE.overrides] += '\nQ01\tQ401\t0\ttripped\t\t'), /题目 Q01 有两行故障/],
    [swap(FILE.components, 'HV_IN\t', 'HV_X\t'), /没有这些设备：HV_X/],
    [(f) => (f[FILE.components] = f[FILE.components]!.replace(/\nREADY\t.*/, '')), /少了设备 READY/],
    [swap(FILE.components, 'deg=0;kv=10', 'deg=0;kv=110'), /kv 应当在 1 到 15/],
    [swap(FILE.components, 'fuse=FU103', 'fuse=FU203'), /QF103 的参数 fuse/],
    [swap(FILE.connections, '\tHV_BUS\tin', '\tHV_NONE\tin'), /不存在的设备 HV_NONE/],
    [swap(FILE.connections, 'HV_IN\tout\tQF101\tin', 'HV_BUS\tout\tQF101\tin'), /环路/],
    [swap(FILE.rules, '!QF103', '!QF999'), /不存在的设备或柜子 QF999/],
    [swap(FILE.rules, 'PRIORITY', 'XOR'), /gateType/],
    [swap(FILE.rules, 'TP_LV1,TP_LV2', '!TP_LV1,TP_LV2'), /rule-ready：.*!TP_LV1/],
    [swap(FILE.rules, 'TP_LV1,TP_LV2', 'door:H3,TP_LV2'), /rule-ready：.*door:H3/],
    [swap(FILE.rules, 'TP_FS1,', '!TP_FS1,'), /rule-ats：.*!TP_FS1/],
    [swap(FILE.rules, 'TP_LV1,TP_LV2,LV_BUS,RTU', ''), /rule-ready：inputs 是空的/],
    [swap(FILE.rules, '\tAND\t', '\tOR\t'), /gateType/],
    [(f) => (f[FILE.rules] = f[FILE.rules]!.replace(/\nrule-ready\t.*/, '')), /综合正常灯.*AND.*恰好有一条/],
    [swap(FILE.rules, 'close:ES103', 'ES103'), /il-es103-close：targetId/],
    [swap(FILE.rules, '!QF103', 'RTU'), /il-es103-close：.*RTU/],
    [(f) => (f[FILE.overrides] += '\nQ01\tHV_IN2\t0\tline_dead\t\tgiven=yes;phase=A'), /第 \d+ 行：.*given=1/],
    [swap(FILE.components, 'deg=0;kv=10', '__proto__=1;deg=0;kv=10'), /HV_IN 没有参数 __proto__/],
    [(f) => (f[FILE.assessment] = f[FILE.assessment]!.replace('"score": 40', '"score": 1e999')), /现在是 Infinity/],
    [(f) => (f[FILE.assessment] = f[FILE.assessment]!.replace('"score": 40', '"score": NaN')), /Assessment\.json：不是合法的 JSON/],
    [(f) => (f[FILE.presentation] = f[FILE.presentation]!.replace(/"title": "[^"]*"/, '"__proto__": {"title": "x"}')), /Q01 的 title/],
    [editJson(FILE.presentation, (v) => (v.questions[0].id = '<script>')), /questions 第 1 项的 id：.*script/],
    [editJson(FILE.rig, (v) => (v.projectId = 'C:\\Windows\\x')), /Rig\.json 的 projectId：.*本机绝对路径/],
    [editJson(FILE.trace, (v) => (v.note = '../../etc')), /StandardTrace.*路径穿越/],
    [editJson(FILE.manifest, (v) => (v.schemaVersion = 'modulepack-9')), /不认识这个题目包的版本/],
  ];
  for (const [edit, message] of cases) await refuses(repack(edit), message);
});

test('内容大得离谱时马上拒绝，报错也不会糊满屏幕', async () => {
  const rows = (row: (i: number) => string) => Array.from({ length: 60_000 }, (_, i) => `\n${row(i)}`).join('');
  const cases: [(f: Record<string, string>) => void, RegExp][] = [
    [(f) => (f[FILE.connections] += rows((i) => `x${i}\tA\t\tB\t\thv`)), /不存在的设备 A/],
    [(f) => (f[FILE.components] += rows((i) => `x${i}\tn\tz\tc\t1\tb\tm\t\t\t`)), /没有这些设备：x0、x1、.* 等 60000 个/],
    [(f) => (f[FILE.rules] += rows((i) => `x${i}\tclose:QF103\tINTERLOCK\tX\t\t`)), /不存在的设备或柜子 X/],
    [(f) => (f[FILE.interaction] = `{"a":${'['.repeat(1e6)}${']'.repeat(1e6)}}`), /Interaction\.json.*嵌套太深/],
    [editJson(FILE.presentation, (v) => (v.questions[0].title = '长'.repeat(1e6))), /questions 第 1 项的 title：有 1000000 个字.*20000/],
    [editJson(FILE.assessment, (v) => (v.questions[0].scoring[0].kind = 'x'.repeat(19_000))), /kind：只能是/],
    [editJson(FILE.manifest, (v) => (v.schemaVersion = 'x'.repeat(4e6))), /不认识这个题目包的版本/],
  ];
  for (const [edit, message] of cases) {
    const bytes = await repack(edit);
    const start = performance.now();
    await assert.rejects(readPack(bytes), (e: Error) => {
      assert.match(e.message, message);
      assert.ok(e.message.length < 500, `报错有 ${e.message.length} 个字`);
      return true;
    });
    assert.ok(performance.now() - start < 3000, `${message} 用了 ${performance.now() - start} 毫秒`);
  }
});

test('有问题的工程在导出时就报错', async () => {
  const p = fixture();
  p.questions[0]!.scoring[0]!.score = 50;
  await assert.rejects(build(p), /分值合计是 110/);
  await assert.rejects(buildPack(fixture(), {}, AT), /Q01.*还没有分析结果/);
});

test('评分能引用的观察与内核的一致', () => {
  const { station } = createProject();
  assert.deepEqual([...testIds(station)], buildTests(buildGraph(station), (id) => id).map((t) => t.id));
});

/* ---------- TSV 与 params ---------- */

test('单元格里的制表符、换行、反斜杠无损往返', () => {
  const cells = ['', ' 前后空格 ', '\t', '\n', '\r\n', '\\', '\\t', '\\\\n\t', '"引号"', 'a;b=c'];
  const rows = cells.map((a, i) => ({ a, b: String(i) }));
  const out = writeTsv(['a', 'b'], rows);
  assert.equal(out.split('\n').length, rows.length + 1);
  assert.deepEqual(readTsv(out, ['a', 'b'], 'x'), rows);
  assert.deepEqual(readTsv(`${out.replaceAll('\n', '\r\n')}\r\n`, ['a', 'b'], 'x'), rows, '接受 Windows 换行');
  assert.throws(() => readTsv('a\tb\n1', ['a', 'b'], 'x'), /x 第 2 行：应当有 2 列/);
  assert.throws(() => readTsv('b\ta', ['a', 'b'], 'x'), /表头/);
  assert.throws(() => readTsv('a\n\\q', ['a'], 'x'), /不认识的转义/);
});

test('params 的数字与字符串各归各', () => {
  const params = {
    n: 85, neg: -8, frac: 9.8, big: 1e21, tiny: 1e-7, s: '85', sci: '1e5', zero: '007', neg2: '-8', plain: 'QF103', empty: '',
    quote: '"', quoted: '"85"', tail: 'a"', esc: 'a;b=c\\', cell: '\t\n', signal: 'ats:ok:I', 'k;=\\': 'v',
  };
  const cell = encodeParams(params);
  assert.deepEqual(decodeParams(cell, 'x'), params);
  assert.equal(encodeParams({ b: '85', a: 85 }), 'a=85;b="85"');
  assert.deepEqual(readTsv(writeTsv(['p'], [{ p: cell }]), ['p'], 'x').map((r) => decodeParams(r.p, 'x')), [params]);
  for (const bad of ['a', 'a=1;a=2', '=1', 'a=1;', 'a=b=c', 'a="1', 'a=1e999', 'a=\\x']) assert.throws(() => decodeParams(bad, 'x'), /^Error: x：/, bad);
});

/* ---------- ZIP ---------- */

/** 按给定的方法和大小手工拼一个单文件 ZIP，用来造不正常的包 */
function rawZip(entries: { name: string; data: Uint8Array; method?: number; size?: number; crc?: number }[]): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data, method = 0, size = data.length, crc = crc32(data) } of entries) {
    const n = Buffer.from(name);
    const common = Buffer.alloc(26);
    [20, 0x800, method, 0, 0x21].forEach((v, i) => common.writeUInt16LE(v, i * 2));
    common.writeUInt32LE(crc, 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(size, 18);
    common.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04'), common, n, Buffer.from(data));
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, n);
    offset += 30 + n.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}
const some = new TextEncoder().encode('内容'.repeat(500));

test('ZIP 读写：STORE 与 deflate 都能读', async () => {
  const files = { 'a/一.txt': '甲', 'b.txt': '' };
  const back = await readZip(writeZip(files));
  assert.deepEqual([...back].map(([k, v]) => [k, new TextDecoder().decode(v)]), Object.entries(files));
  const packed = rawZip([{ name: 'x', data: deflateRawSync(some), method: 8, size: some.length, crc: crc32(some) }]);
  assert.deepEqual((await readZip(packed)).get('x'), some);
  assert.deepEqual([...(await readZip(rawZip([{ name: 'a\\b.txt', data: some }]))).keys()], ['a/b.txt'], 'PowerShell 5 打的包');
  const offset = new Uint8Array(packed.length + 7);
  offset.set(packed, 7);
  assert.deepEqual((await readZip(offset.subarray(7))).get('x'), some, '传进来的可以是大缓冲区里的一段');
});

test('不正常的 ZIP 一律拒绝', async () => {
  const one = (name: string) => rawZip([{ name, data: some }]);
  for (const name of ['../x', 'a/../../x', 'a\\..\\x', '\\x', '/etc/x', 'C:/x', 'c:x', 'a/./x', 'a\u0000b']) await assert.rejects(readZip(one(name)), /路径不安全/, name);
  await assert.rejects(readZip(rawZip([{ name: 'a', data: some }, { name: 'A', data: some }])), /重复的文件/);
  await assert.rejects(readZip(rawZip(Array.from({ length: 201 }, (_, i) => ({ name: `f${i}`, data: some })))), /201 个文件/);
  await assert.rejects(readZip(rawZip([{ name: 'x', data: some, crc: 1 }])), /校验和/);
  await assert.rejects(readZip(rawZip([{ name: 'x', data: some, size: 6 << 20 }])), /5 MB/);
  const five = new Uint8Array(5 << 20);
  await assert.rejects(readZip(rawZip(Array.from({ length: 5 }, (_, i) => ({ name: `f${i}`, data: five })))), /总量上限 20 MB/);
  const bomb = deflateRawSync(new Uint8Array(30 << 20));
  await assert.rejects(readZip(rawZip([{ name: 'x', data: bomb, method: 8, size: 100 }])), /比登记的大/);
  await assert.rejects(readZip(rawZip([{ name: 'x', data: some, method: 8, size: 100 }])), /解压失败|登记的/);
  await assert.rejects(readZip(rawZip([{ name: 'x', data: some, method: 12 }])), /不支持的压缩方式/);
  for (const cut of [0, 10, 200, V21.length - 1]) await assert.rejects(readZip(V21.slice(0, cut)), /不是完整的 ZIP/);
  // 随手改坏一个字节：不管坏在哪里，都不能悄悄读出不一样的内容
  const good = writeZip({ 'a.txt': '甲乙丙' });
  for (let i = 0; i < good.length; i++) {
    const bad = good.slice();
    bad[i]! ^= 0xff;
    const files = await readZip(bad).catch((e: Error) => {
      assert.match(e.message, /[\u4e00-\u9fff]/, `第 ${i} 字节：${e.message}`);
      return null;
    });
    if (files) assert.equal(new TextDecoder().decode(files.get('a.txt')), '甲乙丙', `第 ${i} 字节`);
  }
});

/* ---------- 2.1 ---------- */

test('别的工具重新打的包：系统附带的文件不算数，层级不对说得清', async () => {
  const files = Object.entries(sample.files);
  const zipped = (rename: (path: string) => string, extra: Record<string, string> = {}) =>
    writeZip({ ...Object.fromEntries(files.map(([path, v]) => [rename(path), v])), ...extra });
  const mac = zipped((p) => p, { '__MACOSX/ModulePack/._manifest.json': 'x', 'ModulePack/.DS_Store': 'x', 'ModulePack/Config/Thumbs.db': 'x', 'ModulePack/desktop.ini': 'x' });
  assert.deepEqual((await readPack(mac)).project, fixture());
  await refuses(zipped((p) => `下载/${p}`), /“下载\/ModulePack\/manifest\.json”.*选中 ModulePack 文件夹重新压缩/);
  await refuses(zipped((p) => p.replace('ModulePack/', '')), /“manifest\.json”/);
  await refuses(writeZip({ 'a.txt': '' }), /不是题目包/);
});

test('真实的 2.1 包：迁移后的现场与旧包的预期一致', async () => {
  const { project, from, notes } = await readPack(V21);
  assert.equal(from, '2.1');
  assert.equal(project.name, '铁路电力远动箱变（一级贯通）');
  const q = project.questions[0]!;
  assert.deepEqual([q.fault!.targetId, q.fault!.params], ['FU103', { phases: 'ABC', striker: 'stuck' }]);
  assert.deepEqual([q.modes, q.minutes, q.passScore], [['learn', 'practice', 'exam'], 15, 70]);

  // 旧包 ExpectedResults：HV_OUT=1 TP_HV=10 M_TR=0 TP_LV1=0 LV_BUS=400 M_SIG=400 READY=0
  const { analysis, truth } = solve(project, q);
  const now = Object.fromEntries(analysis.observations.map((o) => [o.testId, o.now]));
  assert.equal(now['look:HV_OUT'], '亮 亮 亮');
  assert.equal(now['hv:TP_HV'], '有电 有电 有电');
  assert.equal(now['look:M_TR'], '0 V');
  assert.equal(now['probe:TP_LV1'], '0 / 0 / 0 V');
  assert.equal(now['look:M_BUS'], '392 V');
  assert.equal(now['look:READY'], '灭');
  assert.deepEqual([truth.atsPosition, new Set(Object.values(truth.loads))], ['II', new Set(['ok'])]);
  assert.equal(analysis.causeId, 'FU103:blown');
  assert.deepEqual(analysis.indistinct, []);
  assert.ok(notes.length > 4);
});

test('2.1 评分换成 3.0 的类别，合计仍是 100', async () => {
  const [q] = (await readPack(V21)).project.questions;
  assert.deepEqual(q!.scoring.map((s) => [s.kind, s.testId ?? '', s.score]), [
    ['conclusion', '', 30], ['evidence', '', 15], ['safety', '', 10], ['restore', '', 15],
    ['observe', 'look:M_TR', 10], ['observe', 'hv:TP_HV', 20],
  ]);
});

test('2.1 的馈线表和馈线测点在 3.0 是同一处，分数合并', async () => {
  const [q] = (await readPack(await old((p) => {
    const { items } = p.trainingModules[0].assessment;
    items[1].targetId = 'M_SIG';
    Object.assign(items[3], { targetId: 'TP_SIG', matchAction: '测量测点' });
    items[2].matchAction = 'constructor';
  }))).project.questions;
  assert.deepEqual(q!.scoring.filter((s) => s.kind === 'observe').map((s) => [s.testId, s.score]), [['probe:TP_NI2', 30]]);
  assert.equal(q!.scoring.find((s) => s.kind === 'evidence')!.score, 15);
});

test('2.1 的标题、工单、提示不泄露答案，也不叫学员硬开柜门', async () => {
  const { project } = await readPack(V21);
  for (const q of project.questions) {
    // 「」里是柜面上写着的设备名称，比如“熔断器上口验电点”，学员本来就看得到
    const seen = [q.title, q.ticket, ...q.hints].join('\n').replace(/「[^」]*」/g, '');
    assert.doesNotMatch(seen, /[A-Z]+_[A-Z]+|熔断|跳闸|卡死|通信中断|FU103|柜门|M_SIG|QF_SIG/, q.id);
  }
  assert.equal(project.questions[0]!.hints.length, 4);
});

test('2.1 其余故障各成一题，现场现象与旧包的预期一致', async () => {
  const { project, notes } = await readPack(V21);
  const seen = project.questions.map((q) => {
    const { analysis, truth } = solve(project, q);
    const off = Object.entries(truth.loads).filter(([, s]) => s === 'off').map(([id]) => id);
    return [q.id, analysis.causeId, analysis.observations.find((o) => o.testId === 'look:M_TR')!.now, off, analysis.indistinct.length];
  });
  assert.deepEqual(seen, [
    ['Q01', 'FU103:blown', '0 V', [], 0],
    ['Q02', 'QF_NI2:tripped', '400 V', ['LD_NI2'], 0],
    ['Q03', 'ATS:jam_II', '400 V', ['LD_NI1', 'LD_NI2', 'LD_NI3'], 0],
    ['Q04', 'RTU:offline', '400 V', [], 0],
  ]);
  assert.match(notes.join('\n'), /双切完全没有输出.*备用线路停电/);
});

test('迁移后的工程可以按 3.0 导出再读回', async () => {
  const { project } = await readPack(V21);
  const again = await readPack((await build(project)).bytes);
  assert.deepEqual(again.project, project);
  assert.deepEqual(again.notes, []);
});

/** 改动旧工程并重新登记摘要 */
async function old(edit: (p: any) => void): Promise<Uint8Array> {
  const files = Object.fromEntries([...(await readZip(V21))].map(([k, v]) => [k, new TextDecoder().decode(v)]));
  const path = 'ModulePack/project.studio.json';
  editJson(path, edit)(files);
  editJson(FILE.manifest, (m) => (m.fileDigests[path] = `crc32:${crc32(new TextEncoder().encode(files[path])).toString(16).padStart(8, '0')}`))(files);
  return writeZip(files);
}

test('2.1 里转不过来的内容会说明，不会悄悄丢', async () => {
  const { project, notes } = await readPack(await old((p) => {
    p.faults[0].overrides[0].faultCode = 'force1';
    p.faults[1].overrides = [{ targetId: 'SRC_BAK', value: 0 }, { targetId: 'Q401', value: 0 }];
    p.faults[2].overrides = [{ targetId: 'QF101', value: 0 }, { targetId: 'T1', value: 0 }];
    p.faults[3].enabled = false;
    p.trainingModules[0].assessment.items[0].score = 11;
  }));
  const all = notes.join('\n');
  assert.deepEqual(project.questions.map((q) => [q.id, q.fault?.targetId, q.backupDead]), [['Q01', undefined, false], ['Q02', 'Q401', true]]);
  assert.match(all, /第 1 题：FU103 设的是“触点粘连/);
  assert.match(all, /旧评分合计不是 100 分/);
  assert.match(all, /F03.*没有转成题目.*QF101、T1/);
  assert.match(all, /停用的故障 F04/);
});

test('2.1 每一种能设的故障都有去处，并且能用现有测点分辨', async () => {
  const devices = ['HV_IN', 'SRC_BAK', 'QF101', 'QF102', 'QF103', 'FU103', 'T1', 'Q401', 'ATS', 'QF_SIG', 'QF_AUX', 'RTU'];
  const { project } = await readPack(await old((p) => {
    p.trainingModules = [];
    p.faults = devices.map((targetId) => ({ id: targetId, name: targetId, enabled: true, description: '', overrides: [{ targetId, value: 0, faultCode: 'force0' }] }));
  }));
  assert.equal(project.questions.length, devices.length);
  for (const [i, q] of project.questions.entries()) {
    const { analysis } = solve(project, q);
    const ready = analysis.observations.find((o) => o.testId === 'look:READY')!.now;
    assert.ok(analysis.causeId, devices[i]);
    assert.deepEqual(analysis.indistinct, [], devices[i]);
    // 工单说灯灭了，灯就得真的灭；没提到的不能让学员到场才发现
    assert.equal(/综合正常灯灭了/.test(q.ticket), ready === '灭' && !['ATS', 'RTU'].includes(devices[i]!), devices[i]);
  }
});

test('2.1 转出来的题面与现场对得上；对不上的旧工单会提醒老师', async () => {
  const devices = ['HV_IN', 'SRC_BAK', 'QF101', 'QF102', 'QF103', 'FU103', 'T1', 'Q401', 'ATS', 'QF_SIG', 'QF_AUX', 'RTU'];
  for (const backup of [false, true]) {
    for (const id of devices) {
      const make = (edit: (p: any) => void) => old((p) => {
        p.faults = [{ id: 'F1', name: `${id} 熔断跳闸停电`, enabled: true, description: '', overrides: [...(backup ? [{ targetId: 'SRC_BAK', value: 0 }] : []), { targetId: id, value: 0 }] }];
        p.trainingModules[0].sourceFaultIds = ['F1'];
        edit(p);
      });
      const where = `${id}${backup ? ' 且备用停电' : ''}`;
      const { project } = await readPack(await make((p) => (p.trainingModules = [])));
      const q = project.questions[0]!;
      const { truth, analysis } = solve(project, q);
      const loads = Object.values(truth.loads);
      const seen = `${q.title}。${q.ticket}`;
      if (/没有断电|负载有电|负载正常/.test(seen)) assert.ok(loads.every((s) => s === 'ok'), `${where}：${seen}`);
      if (/全停|全站负载断电/.test(seen)) assert.ok(loads.every((s) => s === 'off'), `${where}：${seen}`);
      if (/备用侧/.test(seen)) assert.equal(truth.atsPosition, 'II', `${where}：${seen}`);

      // 2.1 向导给每个模块的默认工单都写着 READY=0
      const { notes } = await readPack(await make((p) => (p.trainingModules[0].assessment.taskDescription = '调度中心收到该远动箱变综合告警（READY=0）。')));
      const lit = analysis.observations.find((o) => o.testId === 'look:READY')!.now === '亮';
      assert.equal(notes.some((n) => /工单里.*综合告警.*请改工单/.test(n)), lit, where);
    }
  }
});

test('2.1 老师填过的内容，没带过来的都写进了说明', async () => {
  const { project, notes } = await readPack(await old((p) => {
    const [m] = p.trainingModules;
    Object.assign(p.faults[0].overrides[0], { faultCode: 'param_drop', paramNote: '定值按 63 A 整定' });
    p.faults[1].overrides.push({ targetId: 'SRC_BAK', value: 0 });
    m.assessment.durationMinutes = 7.5;
    m.assessment.passScore = 120;
    m.modes = [];
    m.assessment.taskDescription = 'FU103 熔断，请更换。';
    m.assessment.items[1].targetId = 'M_SIG';
    Object.assign(m.assessment.items[3], { targetId: 'TP_SIG', matchAction: '测量测点', name: '量信号端子' });
  }));
  const all = notes.join('\n');
  const [q1, q2] = project.questions;
  assert.equal(q1!.fault!.paramNote, '定值按 63 A 整定');
  assert.deepEqual([q1!.minutes, q1!.passScore, q1!.modes.length, q2!.backupDead], [8, 70, 3, true]);
  for (const said of [
    /第 1 题.*“定值按 63 A 整定”/, /第 1 题.*定值失配/, /第 1 题.*时限 7\.5 改成 8 分钟、及格线 120 改成 70 分、.*模式/, /第 1 题.*工单里.*答案/,
    /证据 15 分（原“选用高压验电工具”）/, /观察主变低压侧表计 30 分（原“观察主变低压侧表计”“量信号端子”）/, /第 2 题.*备用线路.*已知条件/,
    /违规说明/, /字幕/, /预期值/, /完成条件/, /替代动作/, /接线、规则/,
  ]) assert.match(all, said);

  // 故障转不过来时不知道答案是什么，筛不了，得说一声
  const kept = await readPack(await old((p) => (p.faults[0].overrides[0].faultCode = 'force1')));
  assert.match(kept.project.questions[0]!.hints.join(), /判定高压熔断器熔断/);
  assert.match(kept.notes.join('\n'), /第 1 题.*没有筛过，可能写着答案/);
});

test('2.1 的长文字不会把正则拖死', async () => {
  const start = performance.now();
  await readPack(await old((p) => {
    p.faults[1].description = 'A'.repeat(19_000);
    p.trainingModules[0].practiceSteps = ['A', '（', '（故障时', '。'].flatMap((s) =>
      Array.from({ length: 10 }, () => ({ action: '观察仪表', hint: s.repeat(19_000 / s.length) })));
  }));
  assert.ok(performance.now() - start < 3000, `用了 ${performance.now() - start} 毫秒`);
  await refuses(old((p) => (p.faults[1] = p.faults[0])), /编号 F01 重复/);
  assert.equal((await readPack(await old((p) => delete p.trainingModules))).project.questions.length, 4, '2.1 自己也接受没有模块的工程');
});

test('examples/ 里的示例包是用当前代码生成的', async () => {
  const read = (name: string) => new Uint8Array(readFileSync(new URL(`../examples/${name}.ModulePack.zip`, import.meta.url)));
  assert.deepEqual(read('负载有电-双切在备用侧'), (await build(createProject())).bytes, '示例包过期了，请运行 node tools/examples.ts');
  assert.deepEqual(read('旧版2.1-高压熔断器巡检'), V21);
});

test('2.1 包同样校验完整性和安全红线', async () => {
  const files = Object.fromEntries([...(await readZip(V21))].map(([k, v]) => [k, new TextDecoder().decode(v)]));
  await refuses(writeZip({ ...files, [FILE.rig]: '{}' }), /Rig\.json.*被改过/);
  await refuses(writeZip({ ...files, 'ModulePack/x.txt': '' }), /没有登记/);
  await refuses(old((p) => (p.projectName = '<script >')), /project\.studio\.json 的 projectName.*script/);
  await refuses(old((p) => (p.rigId = 'OTHER')), /站体 "OTHER"/);
});

/* ---------- 文档 ---------- */

test('文档里的故障表、列名和取值与代码一致', () => {
  const doc = readFileSync(new URL('../docs/配置包格式.md', import.meta.url), 'utf8');
  const section = (title: string) => doc.split(`${title}\n`)[1]!.split(/\n##/)[0]!;
  const rows = (title: string) => section(title).split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const ticked = (s: string) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);

  const documented = rows('## faultCode 与参数').flatMap(([ids, code, value, params]) => ticked(ids!).map((id) => {
    const p = Object.fromEntries(params!.split('；').filter((x) => x.includes('=')).map((x) => [ticked(x)[0], ticked(x).slice(1)]));
    return `${id}:${ticked(code!)[0]}=${value} ${JSON.stringify(p)}`;
  }));
  const real = Object.entries(FAULTS).flatMap(([id, options]) => options.map((o) =>
    `${id}:${o.code}=${o.value} ${JSON.stringify(Object.fromEntries((o.params ?? []).map((p) => [p.key, p.options.map((x) => x.value)])))}`));
  assert.deepEqual(documented.sort(), real.sort());

  assert.deepEqual(rows('### Components.tsv').map((r) => ticked(r[0]!)[0]), COLUMNS.components);
  assert.deepEqual(ticked(section('### Connections.tsv').trim().split('，')[0]!), COLUMNS.connections);
  assert.deepEqual(rows('### Rules.tsv').slice(0, COLUMNS.rules.length).map((r) => ticked(r[0]!)[0]), COLUMNS.rules);
  assert.deepEqual(rows('## 文件清单').map((r) => `ModulePack/${ticked(r[0]!)[0]}`).sort(), Object.values(FILE).sort());

  const { components, connections } = createProject().station;
  const allowed = (row: string) => new Set(ticked(rows('### Components.tsv').find((r) => r[0] === `\`${row}\``)![1]!));
  for (const key of ['zone', 'category'] as const) assert.deepEqual(new Set(components.map((c) => c[key])), allowed(key), key);
  for (const { kind } of connections) assert.ok(section('### Connections.tsv').includes(`\`${kind}\``), kind);
  for (const key of new Set(components.flatMap((c) => Object.keys(c.params)))) assert.match(section('### Components.tsv'), new RegExp(`\`${key}[\`=]`), key);
});
