import { ATS_CONDITIONS, faultOption, FAULTS, makeOverride } from '../station/faults.ts';
import { createProject, type Project } from '../station/project.ts';
import { DEFAULT_SCORING, newQuestion, type Question } from '../station/question.ts';
import { STATION } from '../station/station.ts';

export const KEY = 'tframework-redesign:project';

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => v !== null && typeof v === 'object' && !Array.isArray(v);
const dict = (v: unknown): Dict => (isDict(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const within = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

function mendFault(v: unknown): Question['fault'] {
  const f = dict(v);
  const [id, code, params] = [text(f.targetId), text(f.faultCode), dict(f.params)];
  const option = Object.hasOwn(FAULTS, id) ? faultOption(id, code) : undefined;
  if (!option) return null;
  const valid = (option.params ?? []).filter((p) => p.options.some((o) => o.value === params[p.key]));
  return { ...makeOverride(id, code, Object.fromEntries(valid.map((p) => [p.key, params[p.key] as string]))), paramNote: text(f.paramNote) };
}

/** 范围与题目包读取时一致，免得存得下、导不出 */
const CONDITION: Record<string, (v: unknown) => boolean> = {
  prefer: (v) => v === 'I',
  mode: (v) => v === 'manual' || ATS_CONDITIONS[0]!.options.some((o) => o.value === v),
  sense: (v) => v === '3ph' || v === 'A',
  uvPct: (v) => Number(v) >= 30 && Number(v) <= 95,
  ovPct: (v) => Number(v) >= 100 && Number(v) <= 130,
  transferMs: (v) => Number(v) >= 0 && Number(v) <= 60_000,
  returnMs: (v) => Number(v) >= 0 && Number(v) <= 3_600_000,
};

const KINDS = ['conclusion', 'evidence', 'safety', 'restore', 'observe'];
const goodScore = (v: unknown): boolean => {
  const s = dict(v);
  return ['id', 'name', 'description', 'wrongFeedback'].every((k) => typeof s[k] === 'string')
    && typeof s.required === 'boolean' && within(s.score, 0, 100) && KINDS.includes(text(s.kind)) && (s.kind !== 'observe' || Boolean(text(s.testId)));
};

function mendQuestion(v: unknown, id: string): Question {
  const q = dict(v);
  const base = newQuestion(id);
  const scoring = list(q.scoring);
  const modes = base.modes.filter((m) => list(q.modes).includes(m));
  return {
    id,
    title: text(q.title, base.title),
    ticket: text(q.ticket),
    fault: mendFault(q.fault),
    conditions: isDict(q.conditions)
      ? Object.fromEntries(Object.entries(q.conditions).filter(([k, x]) => ['string', 'number'].includes(typeof x) && Object.hasOwn(CONDITION, k) && CONDITION[k]!(x))) as Question['conditions']
      : base.conditions,
    backupDead: q.backupDead === true,
    modes: modes.length ? modes : base.modes,
    minutes: within(q.minutes, 1, 600) ? q.minutes : base.minutes,
    passScore: within(q.passScore, 0, 100) ? q.passScore : base.passScore,
    scoring: scoring.length && scoring.every(goodScore) ? (scoring as Question['scoring']) : structuredClone(DEFAULT_SCORING),
    hints: list(q.hints).filter((h) => typeof h === 'string'),
    explanation: text(q.explanation),
  };
}

/** 站体坏一点内核就起不来，所以不逐项修，不完整就整个换回模板 */
function goodStation(v: unknown): v is Project['station'] {
  const s = dict(v);
  const shaped = (rows: unknown, sample: object) => {
    const fields = Object.entries(sample);
    return Array.isArray(rows) && rows.every((r) => isDict(r) && fields.every(([k, x]) => typeof r[k] === typeof x && Array.isArray(r[k]) === Array.isArray(x) && r[k] !== null));
  };
  if (!(['components', 'connections', 'rules'] as const).every((t) => shaped(s[t], STATION[t][0]!))) return false;
  const { components, connections, rules } = v as Project['station'];
  const ids = new Set(components.map((c) => c.id));
  return ids.size === STATION.components.length && STATION.components.every((c) => ids.has(c.id))
    && connections.every((c) => ids.has(c.from) && ids.has(c.to)) && rules.filter((r) => r.gateType === 'PRIORITY').length === 1;
}

function mend(saved: unknown): Project | null {
  const p = dict(saved);
  const rows = list(p.questions).filter(isDict);
  if (!rows.length) return null;
  const base = createProject();
  const ids = new Set<string>();
  const questions = rows.map((q, i) => {
    let id = text(q.id).trim() ? (q.id as string) : `Q${String(i + 1).padStart(2, '0')}`;
    while (ids.has(id)) id += '-2';
    ids.add(id);
    return mendQuestion(q, id);
  });
  const name = (key: 'id' | 'name' | 'version') => (text(p[key]).trim() ? (p[key] as string) : base[key]);
  return { id: name('id'), name: name('name'), version: name('version'), station: goodStation(p.station) ? p.station : base.station, questions };
}

/** 键的先后不算差异 */
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (isDict(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/**
 * 只存题目。试做过程从不落盘，也就不可能混进题目里。
 * 存的内容坏了就能救多少救多少，并告诉老师；原文另存一份，不被新内容盖掉。
 */
export function loadProject(): { project: Project; warning: string } {
  let raw: string | null = null;
  let project: Project | null = null;
  let intact = false;
  try {
    raw = localStorage.getItem(KEY);
    const saved: unknown = JSON.parse(raw ?? 'null');
    project = mend(saved);
    intact = project !== null && canonical(project) === canonical(saved);
  } catch {
    // 不是 JSON，或浏览器不给用存储：当作没存过
  }
  if (raw === null || intact) return { project: project ?? createProject(), warning: '' };
  try {
    localStorage.setItem(`${KEY}:damaged`, raw);
  } catch {
    // 存不下就算了，不能因此打不开
  }
  return {
    project: project ?? createProject(),
    warning: project ? '上次保存的内容有缺损，缺的部分用了默认值，请逐题核对。' : '上次保存的内容读不出来，打开的是样例题。',
  };
}

export function saveProject(project: Project): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(project));
    return true;
  } catch {
    return false;
  }
}
