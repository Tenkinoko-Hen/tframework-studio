import type { StationModel } from '../kernel/contract.ts';

/** 外来数据的取值检查。类型不对就停在第一处，并说清在哪个文件的哪个位置。 */

/** 报错里常要引用包里的内容，那可能有几兆长，掐掉中间，头尾留着 */
const clip = (s: string): string => (s.length > 400 ? `${s.slice(0, 300)}……${s.slice(-80)}` : s);

export function fail(where: string, why: string): never {
  throw new Error(clip(`${where}：${why}`));
}

export const show = (v: unknown) => (v === undefined ? '空' : typeof v === 'number' ? String(v) : JSON.stringify(v));

export const listed = (ids: string[]) => (ids.length > 10 ? `${ids.slice(0, 10).join('、')} 等 ${ids.length} 个` : ids.join('、'));

export function record(v: unknown, where: string): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(where, '应当是一个对象。');
}

export function list(v: unknown, where: string): unknown[] {
  return Array.isArray(v) ? v : fail(where, '应当是一个列表。');
}

export function text(v: unknown, where: string): string {
  return typeof v === 'string' ? v : fail(where, `应当是文字，现在是 ${show(v)}。`);
}

export function filled(v: unknown, where: string): string {
  return text(v, where).trim() ? (v as string) : fail(where, '不能为空。');
}

export function integer(v: unknown, where: string, min: number, max: number): number {
  return Number.isInteger(v) && (v as number) >= min && (v as number) <= max
    ? (v as number)
    : fail(where, `应当是 ${min} 到 ${max} 的整数，现在是 ${show(v)}。`);
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], where: string): T {
  return options.includes(v as T) ? (v as T) : fail(where, `只能是 ${options.map((o) => o || '空').join(' / ')}，现在是 ${show(v)}。`);
}

/** 用外来的键查表。直接写 table[key]，遇到 constructor 这类键会查到原型上去 */
export const lookup = <T>(table: Record<string, T>, key: unknown): T | undefined =>
  Object.hasOwn(table, String(key)) ? table[String(key)] : undefined;

export function unique(ids: string[], where: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) fail(where, `编号 ${id} 重复。`);
    seen.add(id);
  }
}

/** 沿用 2.1 的交付红线：配置包只有数据，不带脚本，也不指向本机路径 */
const FORBIDDEN: [RegExp, string][] = [
  [/<script[\s>]/i, '含有 script 标签'],
  [/\beval\s*\(/i, '含有 eval 调用'],
  [/new\s+Function\s*\(/i, '含有动态函数代码'],
  [/^[A-Za-z]:\\/, '是本机绝对路径'],
  [/\.\.[/\\]/, '含有 ../ 路径穿越'],
];

/** 给人看的文字。界面一律当纯文本显示，提到 <script> 或 D:\ 也不会被执行，不能因此不让老师导出 */
const PROSE = new Set(['name', 'description', 'title', 'ticket', 'hints', 'explanation', 'wrongFeedback', 'message', 'paramNote']);
const LONGEST = 20_000;
const DEEPEST = 20;

export function rejectUnsafe(v: unknown, where: string, prose = false, depth = 0) {
  if (typeof v === 'string') {
    if (v.length > LONGEST) fail(where, `有 ${v.length} 个字，最多 ${LONGEST} 个。`);
    const hit = prose ? undefined : FORBIDDEN.find(([re]) => re.test(v));
    if (hit) fail(where, `${hit[1]}，题目包里不允许出现。`);
  } else if (v !== null && typeof v === 'object') {
    // 套上几十万层，递归会把调用栈用光
    if (depth > DEEPEST) fail(where, '嵌套太深。');
    for (const [k, x] of Object.entries(v)) {
      if (Array.isArray(v)) rejectUnsafe(x, `${where} 第 ${Number(k) + 1} 项`, prose, depth + 1);
      else {
        rejectUnsafe(k, where);
        rejectUnsafe(x, `${where} 的 ${k}`.replace('项 的', '项的'), PROSE.has(k), depth + 1);
      }
    }
  }
}

/**
 * 评分项能引用的观察与测量。规则与参考内核 buildTests 相同，由 pack.test.ts 核对；
 * 不直接引用内核代码，是因为换成 C# 内核后那个目录会删掉。
 */
export function testIds(station: StationModel): Set<string> {
  return new Set(
    station.components.flatMap((c) => {
      if (c.category === 'testpoint') return [`${c.zone === 'hv' ? 'hv' : 'probe'}:${c.id}`];
      return ['lamp', 'meter', 'switch', 'control'].includes(c.category) && !c.params.earth && c.id !== 'RTU' ? [`look:${c.id}`] : [];
    }),
  );
}
