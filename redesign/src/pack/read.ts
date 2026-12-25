import type {
  Assist, ComponentRow, ConnectionRow, OverrideRow, Params, RuleRow, ScoreItem, StationModel,
} from '../kernel/contract.ts';
import { FAULTS, faultOption } from '../station/faults.ts';
import type { Project, Question } from '../station/project.ts';
import { CABINETS, CORE_VERSION, RIG_ID, RIG_REVISION, STATION } from '../station/station.ts';
import { fail, filled, integer, list, listed, lookup, oneOf, record, rejectUnsafe, show, testIds, text, unique } from './check.ts';
import { COLUMNS, FILE, IDENTITY, SCHEMA, SCHEMA_21, sha256 } from './format.ts';
import { migrate21, PROJECT_21 } from './migrate21.ts';
import { decodeParams, encodeParams, readTsv } from './tsv.ts';
import { crc32, readZip } from './zip.ts';

/** Windows 和 macOS 压缩文件夹时自己塞进去的 */
const JUNK = /^__MACOSX\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

/** 报错时用的短路径 */
const short = (path: string) => path.replace('ModulePack/', '');

export async function readPack(bytes: Uint8Array): Promise<{ project: Project; from: '3.0' | '2.1'; notes: string[] }> {
  const files = await readZip(bytes);
  for (const path of files.keys()) if (JUNK.test(path)) files.delete(path);
  if (!files.has(FILE.manifest)) {
    const found = [...files.keys()].find((path) => /(^|\/)manifest\.json$/.test(path));
    throw new Error(found ? `ModulePack 文件夹不在压缩包的最外层，只找到“${found}”。请直接选中 ModulePack 文件夹重新压缩。` : `这不是题目包：压缩包里没有 ${FILE.manifest}。`);
  }
  const manifest = record(parseJson(files, FILE.manifest), 'manifest.json');
  const schema = manifest.schemaVersion;
  if (schema !== SCHEMA && schema !== SCHEMA_21) {
    return fail('不认识这个题目包的版本', `现在是 ${show(schema)}，只能读 ${SCHEMA} 和 ${SCHEMA_21}。`);
  }
  await checkDigests(files, record(manifest.fileDigests, 'manifest.json 的 fileDigests'), schema);

  for (const path of files.keys()) if (path.endsWith('.json')) rejectUnsafe(parseJson(files, path), short(path));
  if (schema === SCHEMA_21) return { ...migrate21(parseJson(files, PROJECT_21)), from: '2.1' };
  return { ...readProject(files, manifest), from: '3.0' };
}

/* ---------- 完整性 ---------- */

type Files = Map<string, Uint8Array<ArrayBuffer>>;

function decode(files: Files, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(files.get(path)!);
  } catch {
    return fail(short(path), '不是 UTF-8 编码。');
  }
}

function parseJson(files: Files, path: string): unknown {
  const source = decode(files, path);
  try {
    return JSON.parse(source);
  } catch {
    return fail(short(path), '不是合法的 JSON。');
  }
}

async function checkDigests(files: Files, digests: Record<string, unknown>, schema: string) {
  const required = schema === SCHEMA ? Object.values(FILE) : [FILE.manifest, PROJECT_21];
  for (const path of [...required, ...Object.keys(digests)]) {
    if (!files.has(path)) fail('题目包不完整', `缺少文件 ${path}。`);
  }
  for (const [path, bytes] of files) {
    if (path === FILE.manifest) continue;
    if (!Object.hasOwn(digests, path)) throw new Error(`题目包里多出一个没有登记的文件：${path}。`);
    // 2.1 在不是 https 的网页里导出时，摘要退化成了 CRC32
    const weak = schema === SCHEMA_21 && String(digests[path]).startsWith('crc32:');
    const actual = weak ? `crc32:${crc32(bytes).toString(16).padStart(8, '0')}` : await sha256(bytes);
    if (actual !== digests[path]) throw new Error(`${path} 的内容与登记的摘要不符，文件被改过。`);
  }
}

/* ---------- 站体 ---------- */

/** 数值参数允许与模板不同，但要在这个范围内 */
const RANGE: Record<string, [number, number]> = {
  kv: [1, 15],
  deg: [-180, 180],
  uvPct: [30, 95],
  ovPct: [100, 130],
  transferMs: [0, 60_000],
  returnMs: [0, 3_600_000],
};
const ATS_RANGE = ['uvPct', 'ovPct', 'transferMs', 'returnMs'];
const ATS_WORDS: Record<string, string[]> = {
  // 内核只支持以一级贯通为主用
  prefer: ['I'],
  mode: ['auto-return', 'auto-hold', 'manual'],
  sense: ['3ph', 'A'],
};

function inRange(key: string, value: unknown, where: string) {
  const [min, max] = RANGE[key]!;
  const n = Number(value);
  if (!(n >= min && n <= max)) fail(where, `${key} 应当在 ${min} 到 ${max} 之间，现在是 ${value}。`);
}

/** 双切的工作方式和定值，站体规则与题目的已知条件用同一套 */
function checkAtsParams(params: Params, where: string) {
  for (const [k, v] of Object.entries(params)) {
    const words = lookup(ATS_WORDS, k);
    if (words) oneOf(v, words, `${where} 的 ${k}`);
    else if (ATS_RANGE.includes(k)) inRange(k, v, where);
    else fail(where, `双切没有 ${k} 这个参数。`);
  }
}

const bit = (v: string, where: string): 0 | 1 => (oneOf(v, ['0', '1'], where) === '1' ? 1 : 0);

/** 还原转义之后再查内容：原文里“待查..”后面跟一个换行，写成 ..\n 就像路径穿越了 */
const table = <C extends string>(files: Files, path: string, columns: readonly C[]) =>
  readTsv(decode(files, path), columns, short(path)).map((row, i) => {
    const where = `${short(path)} 第 ${i + 2} 行`;
    rejectUnsafe(row, where);
    return { row, where };
  });

function readStation(files: Files): StationModel {
  const components = table(files, FILE.components, COLUMNS.components).map(({ row, where }): ComponentRow => ({
    ...row,
    baseValue: bit(row.baseValue, `${where} 的 baseValue`),
    side: oneOf(row.side, ['I', 'II', ''], `${where} 的 side`),
    params: decodeParams(row.params, where),
  }));
  const connections: ConnectionRow[] = table(files, FILE.connections, COLUMNS.connections).map(({ row }) => row);
  const rules = table(files, FILE.rules, COLUMNS.rules).map(({ row, where }): RuleRow => ({
    ...row,
    gateType: oneOf(row.gateType, ['AND', 'PRIORITY', 'INTERLOCK'], `${where} 的 gateType`),
    inputs: row.inputs ? row.inputs.split(',') : [],
    params: decodeParams(row.params, where),
  }));
  checkComponents(components);
  checkConnections(connections, components);
  checkRules(rules, components);
  return { components, connections, rules };
}

/** 图纸、三维部件和故障清单都按编号对应当前模板，所以设备不能多也不能少，类别和位置也不能变 */
function checkComponents(components: ComponentRow[]) {
  const file = short(FILE.components);
  const template = new Map(STATION.components.map((c) => [c.id, c]));
  unique(components.map((c) => c.id), file);
  const extra = components.filter((c) => !template.has(c.id)).map((c) => c.id);
  const missing = [...template.keys()].filter((id) => !components.some((c) => c.id === id));
  if (extra.length) fail(file, `当前站体模板没有这些设备：${listed(extra)}。`);
  if (missing.length) fail(file, `少了设备 ${listed(missing)}。`);

  for (const c of components) {
    const base = template.get(c.id)!;
    filled(c.name, `${file} 的 ${c.id} 名称`);
    for (const key of ['zone', 'category', 'valueType', 'meshId', 'side', 'cabinet'] as const) {
      if (c[key] !== base[key]) fail(file, `${c.id} 的 ${key} 是“${c[key]}”，当前模板是“${base[key]}”。`);
    }
    for (const key of new Set([...Object.keys(c.params), ...Object.keys(base.params)])) {
      const [now, was] = [c.params[key], lookup(base.params, key)];
      if (was === undefined) fail(file, `${c.id} 没有参数 ${key}。`);
      if (lookup(RANGE, key) && typeof now === 'number' && typeof was === 'number') inRange(key, now, `${file} 的 ${c.id}`);
      else if (now !== was) fail(file, `${c.id} 的参数 ${key} 是“${now ?? ''}”，当前模板是“${was}”。`);
    }
  }
}

function checkConnections(connections: ConnectionRow[], components: ComponentRow[]) {
  const file = short(FILE.connections);
  const byId = new Map(components.map((c) => [c.id, c]));
  unique(connections.map((c) => c.id), file);
  const upstream = new Map<string, number>();
  for (const c of connections) {
    for (const id of [c.from, c.to]) if (!byId.has(id)) fail(file, `连接 ${c.id} 指向不存在的设备 ${id}。`);
    oneOf(c.kind, ['hv', 'lv', 'signal', 'control'], `${file} 的 ${c.id} 的 kind`);
    const n = (upstream.get(c.to) ?? 0) + 1;
    upstream.set(c.to, n);
    if (n > (byId.get(c.to)!.category === 'ats' ? 2 : 1)) fail(file, `${c.to} 的上游多于一个，不知道该由谁供电。`);
  }
  // 一层层去掉没有上游的设备引出的连接，去不完的就是环
  let left = connections;
  for (;;) {
    const fed = new Set(left.map((c) => c.to));
    const next = left.filter((c) => fed.has(c.from));
    if (next.length === left.length) break;
    left = next;
  }
  if (left.length) fail(file, `连接成了环路：${listed(left.map((c) => c.id))}。`);
}

/** 除闭锁外，求解只认这两条规则。写成别的样子不会报错，只会不起作用，或者让求解中途出错，所以在这里拦下 */
const SOLE = [
  { gateType: 'PRIORITY', targetId: 'ATS', name: '双电源择一（ATS，PRIORITY）' },
  { gateType: 'AND', targetId: 'READY', name: '综合正常灯（READY，AND）' },
];

function checkRules(rules: RuleRow[], components: ComponentRow[]) {
  const file = short(FILE.rules);
  const devices = new Set(components.map((c) => c.id));
  const movable = new Set([...components.filter((c) => c.category === 'switch').map((c) => c.id), ...CABINETS.map((c) => `door:${c.id}`)]);
  unique(rules.map((r) => r.id), file);
  for (const r of rules) {
    const where = `${file} 的 ${r.id}`;
    if (!r.inputs.length) fail(where, 'inputs 是空的。');
    const target = r.targetId.replace(/^(open|close):/, '');
    for (const ref of [target, ...r.inputs.map((i) => i.replace(/^!/, ''))]) {
      if (!devices.has(ref) && !movable.has(ref)) fail(where, `引用了不存在的设备或柜子 ${ref}。`);
    }
    if (r.gateType === 'INTERLOCK') {
      const switching = target !== r.targetId;
      if (!movable.has(target) || switching === target.startsWith('door:')) fail(where, `targetId 应当写成 close:开关、open:开关 或 door:柜子，现在是 ${r.targetId}。`);
      const odd = r.inputs.find((i) => !movable.has(i.replace(/^!/, '')));
      if (odd !== undefined) fail(where, `闭锁只能看开关和柜门的位置，不能看 ${odd}。`);
      continue;
    }
    if (!SOLE.some((s) => s.gateType === r.gateType && s.targetId === r.targetId)) fail(where, `除了闭锁，只支持${SOLE.map((s) => s.name).join('和')}，现在是 ${r.targetId}，${r.gateType}。`);
    const odd = r.inputs.find((i) => !devices.has(i));
    if (odd !== undefined) fail(where, `输入只能直接写设备编号，不能写 ${odd}。`);
    if (r.gateType === 'PRIORITY') {
      if (r.inputs.length !== 2) fail(where, '双电源择一要有主用、备用两个输入。');
      checkAtsParams(r.params, where);
    }
  }
  for (const { gateType, name } of SOLE) if (rules.filter((r) => r.gateType === gateType).length !== 1) fail(file, `${name}规则应当恰好有一条。`);
}

/** 键的先后不算差异 */
const canonical = (row: object): string =>
  JSON.stringify(row, (key, v) => (key === 'params' ? Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)) : v));

/** 站体以包内为准；与当前模板不一样的地方要让老师知道 */
function differences(station: StationModel): string[] {
  return (['components', 'connections', 'rules'] as const).flatMap((table) => {
    const index = (rows: { id: string }[]) => new Map(rows.map((r) => [r.id, canonical(r)]));
    const [ours, theirs] = [index(STATION[table]), index(station[table])];
    const ids = [...new Set([...ours.keys(), ...theirs.keys()])].filter((id) => ours.get(id) !== theirs.get(id));
    return ids.length ? [`${short(FILE[table])} 与当前站体模板有出入，已按包内的来：${listed(ids)}。`] : [];
  });
}

/* ---------- 题目 ---------- */

/** 同一道题的几行里，双切设置和“备用线路停电”是已知条件，剩下的那行才是故障 */
function readFaults(files: Files, ids: string[]): Map<string, Pick<Question, 'fault' | 'conditions' | 'backupDead'>> {
  const result = new Map(ids.map((id) => [id, { fault: null as OverrideRow | null, conditions: {} as Params, backupDead: false }]));
  const taken = new Set<string>();
  for (const { row, where } of table(files, FILE.overrides, COLUMNS.overrides)) {
    const q = result.get(row.faultId) ?? fail(where, `题目 ${row.faultId} 不在 ${short(FILE.workflow)} 里。`);
    const value = bit(row.value, `${where} 的 value`);
    const params = decodeParams(row.params, where);
    const role = row.faultCode === 'set' ? '双切设置' : params.given === undefined ? '故障' : '备用停电条件';
    if (taken.has(`${row.faultId} ${role}`)) fail(where, `题目 ${row.faultId} 有两行${role}，每道题最多一行。`);
    taken.add(`${row.faultId} ${role}`);

    if (role === '双切设置') {
      if (row.targetId !== 'ATS') fail(where, `set 只能用在 ATS 上，现在是 ${row.targetId}。`);
      checkAtsParams(params, where);
      q.conditions = params;
    } else if (role === '备用停电条件') {
      if (row.targetId !== 'HV_IN2' || row.faultCode !== 'line_dead' || encodeParams(params) !== 'given=1') {
        fail(where, '已知条件只能是综合贯通线路停电，写成 HV_IN2、line_dead、given=1。');
      }
      q.backupDead = true;
    } else {
      checkFault(row.targetId, row.faultCode, value, params, where);
      // 工程里题目自己的 faultId 不起作用，统一成编辑器新建时的写法
      q.fault = { faultId: 'Q', targetId: row.targetId, value, faultCode: row.faultCode, paramNote: row.paramNote, params };
    }
  }
  return result;
}

function checkFault(deviceId: string, code: string, value: 0 | 1, params: Params, where: string) {
  if (!STATION.components.some((c) => c.id === deviceId)) fail(where, `没有设备 ${deviceId}。`);
  const option = faultOption(deviceId, code);
  if (!option) {
    const codes = FAULTS[deviceId]?.map((f) => f.code).join('、');
    return fail(where, `${deviceId} 没有故障代码 ${code}，${codes ? `可用的有 ${codes}` : '这台设备不能设故障'}。`);
  }
  if (value !== option.value) fail(where, `${deviceId} ${code} 的 value 应当是 ${option.value}。`);
  const allowed = option.params ?? [];
  for (const key of Object.keys(params)) if (!allowed.some((p) => p.key === key)) fail(where, `${code} 没有参数 ${key}。`);
  for (const p of allowed) oneOf(params[p.key], p.options.map((o) => o.value), `${where} 的参数 ${p.key}`);
}

function readScoring(value: unknown, tests: Set<string>, where: string): ScoreItem[] {
  const items = list(value, where).map((x, i): ScoreItem => {
    const at = `${where} 第 ${i + 1} 项`;
    const s = record(x, at);
    const kind = oneOf(s.kind, ['conclusion', 'evidence', 'safety', 'restore', 'observe'], `${at}的 kind`);
    const item: ScoreItem = {
      id: filled(s.id, `${at}的 id`),
      name: text(s.name, `${at}的 name`),
      description: text(s.description, `${at}的 description`),
      score: integer(s.score, `${at}的 score`, 0, 100),
      required: typeof s.required === 'boolean' ? s.required : fail(`${at}的 required`, '应当是 true 或 false。'),
      kind,
      wrongFeedback: text(s.wrongFeedback, `${at}的 wrongFeedback`),
    };
    if (kind === 'observe') {
      const testId = text(s.testId, `${at}的 testId`);
      item.testId = tests.has(testId) ? testId : fail(at, `站上没有 ${testId} 这个观察或测点。`);
    }
    return item;
  });
  unique(items.map((s) => s.id), where);
  const total = items.reduce((n, s) => n + s.score, 0);
  if (total !== 100) fail(where, `分值合计是 ${total}，必须是 100。`);
  return items;
}

function readProject(files: Files, manifest: Record<string, unknown>): { project: Project; notes: string[] } {
  const rigFile = short(FILE.rig);
  const rig = record(parseJson(files, FILE.rig), rigFile);
  for (const key of IDENTITY) {
    if (filled(rig[key], `${rigFile} 的 ${key}`) !== manifest[key]) fail('manifest.json', `${key} 与 ${rigFile} 不一致，其中一个被改过。`);
  }
  if (Number.isNaN(Date.parse(text(manifest.exportedAt, 'manifest.json 的 exportedAt')))) fail('manifest.json', 'exportedAt 不是有效的时间。');
  if (rig.rigId !== RIG_ID) fail(rigFile, `这个包属于站体 ${rig.rigId}，当前站体是 ${RIG_ID}。`);

  const station = readStation(files);
  const notes = differences(station);
  const extra = [...files.keys()].filter((path) => !Object.values<string>(FILE).includes(path));
  if (extra.length) notes.push(`包里还有 3.0 格式之外的文件，没有读取：${listed(extra)}。`);
  if (rig.rigRevision !== RIG_REVISION || rig.coreVersion !== CORE_VERSION) {
    notes.unshift(`这个包由站体 ${rig.rigRevision}、求解核 ${rig.coreVersion} 导出，当前是 ${RIG_REVISION}、${CORE_VERSION}，请重新试运行核对。`);
  }

  /** 三个 Config 文件各管题目的一部分，题号必须对得上 */
  const byQuestion = (path: string) => {
    const file = short(path);
    const rows = list(record(parseJson(files, path), file).questions, `${file} 的 questions`).map((x, i) => {
      const q = record(x, `${file} 第 ${i + 1} 题`);
      return [filled(q.id, `${file} 第 ${i + 1} 题的 id`), q] as const;
    });
    unique(rows.map(([id]) => id), file);
    return new Map(rows);
  };
  const workflow = byQuestion(FILE.workflow);
  const presentation = byQuestion(FILE.presentation);
  const assessment = byQuestion(FILE.assessment);
  const ids = [...workflow.keys()];
  if (!ids.length) fail(short(FILE.workflow), '一道题也没有。');
  for (const [path, map] of [[FILE.presentation, presentation], [FILE.assessment, assessment]] as const) {
    const odd = [...ids.filter((id) => !map.has(id)), ...[...map.keys()].filter((id) => !workflow.has(id))];
    if (odd.length) fail(short(path), `题目与 ${short(FILE.workflow)} 对不上：${listed(odd)}。`);
  }

  const faults = readFaults(files, ids);
  const tests = testIds(station);
  const questions = ids.map((id): Question => {
    const at = (path: string, field: string) => `${short(path)} 的题目 ${id} 的 ${field}`;
    const [w, p, a] = [workflow.get(id)!, presentation.get(id)!, assessment.get(id)!];
    const modes = list(w.modes, at(FILE.workflow, 'modes')).map((m): Assist => oneOf(m, ['learn', 'practice', 'exam'], at(FILE.workflow, 'modes')));
    unique(modes, at(FILE.workflow, 'modes'));
    if (!modes.length) fail(at(FILE.workflow, 'modes'), '至少要有一种模式。');
    return {
      id,
      title: filled(p.title, at(FILE.presentation, 'title')),
      ticket: text(p.ticket, at(FILE.presentation, 'ticket')),
      ...faults.get(id)!,
      modes,
      minutes: integer(a.minutes, at(FILE.assessment, 'minutes'), 1, 600),
      passScore: integer(a.passScore, at(FILE.assessment, 'passScore'), 0, 100),
      scoring: readScoring(a.scoring, tests, at(FILE.assessment, 'scoring')),
      hints: list(w.hints, at(FILE.workflow, 'hints')).map((h) => text(h, at(FILE.workflow, 'hints'))),
      explanation: text(p.explanation, at(FILE.presentation, 'explanation')),
    };
  });
  return {
    project: { id: rig.projectId as string, name: rig.projectName as string, version: rig.projectVersion as string, station, questions },
    notes,
  };
}
