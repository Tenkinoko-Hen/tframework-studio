import type { Params } from '../kernel/contract.ts';
import { fail } from './check.ts';

/**
 * TSV 与 params 列。两层转义互不相干：先还原单元格，再拆 params。
 *
 * 单元格：\t \n \r \\
 * params：k=v;k=v，其中 \; \= \\
 *
 * 数字与字符串：符合 JSON 数字写法的是数字，其余是字符串。
 * 字符串恰好长得像数字、或以双引号开头时，外面包一层双引号，例如 uvPct="85"。
 */

const CELL: Record<string, string> = { t: '\t', n: '\n', r: '\r', '\\': '\\' };
const PARAM: Record<string, string> = { ';': ';', '=': '=', '\\': '\\' };
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

const escapeWith = (table: Record<string, string>) => {
  const letter = new Map(Object.entries(table).map(([k, v]) => [v, k]));
  return (s: string) => s.replace(/[\t\n\r\\;=]/g, (c) => (letter.has(c) ? `\\${letter.get(c)}` : c));
};
const escapeCell = escapeWith(CELL);
const escapeParam = escapeWith(PARAM);

const unescape = (s: string, table: Record<string, string>, where: string): string =>
  s.replace(/\\(.?)/gs, (all, c: string) => table[c] ?? fail(where, `不认识的转义“${all}”。`));

export function writeTsv<C extends string>(columns: readonly C[], rows: Record<C, string | number>[]): string {
  return [columns.join('\t'), ...rows.map((r) => columns.map((c) => escapeCell(String(r[c]))).join('\t'))].join('\n');
}

export function readTsv<C extends string>(text: string, columns: readonly C[], name: string): Record<C, string>[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const [head, ...rows] = lines;
  if (head !== columns.join('\t')) fail(name, `表头应当依次是 ${columns.join('、')}。`);
  return rows.map((line, i) => {
    const where = `${name} 第 ${i + 2} 行`;
    const cells = line.split('\t');
    if (cells.length !== columns.length) fail(where, `应当有 ${columns.length} 列，现在有 ${cells.length} 列。`);
    return Object.fromEntries(columns.map((c, k) => [c, unescape(cells[k]!, CELL, where)])) as Record<C, string>;
  });
}

const encodeValue = (v: string | number): string =>
  typeof v === 'number' ? String(v) : escapeParam(NUMBER.test(v) || v.startsWith('"') ? `"${v}"` : v);

/** 键按字母排序：同样的参数不管以什么顺序设进去，写出来都一样 */
export const encodeParams = (p: Params): string =>
  Object.keys(p).sort().map((k) => `${escapeParam(k)}=${encodeValue(p[k]!)}`).join(';');

/** 按没有转义的分隔符拆开，转义原样留着 */
function split(s: string, separator: string): string[] {
  const parts = [''];
  const add = (c: string) => (parts[parts.length - 1] += c);
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') add(s.slice(i, ++i + 1));
    else if (s[i] === separator) parts.push('');
    else add(s[i]!);
  }
  return parts;
}

function decodeValue(raw: string, where: string): string | number {
  const v = unescape(raw, PARAM, where);
  if (NUMBER.test(v)) return Number.isFinite(Number(v)) ? Number(v) : fail(where, `数字 ${v} 太大。`);
  if (!v.startsWith('"')) return v;
  return v.length > 1 && v.endsWith('"') ? v.slice(1, -1) : fail(where, `params 里的引号没有成对：${v}。`);
}

export function decodeParams(cell: string, where: string): Params {
  if (!cell) return {};
  const pairs = split(cell, ';').map((pair) => {
    const [key = '', value, ...rest] = split(pair, '=');
    if (!key || value === undefined || rest.length) fail(where, `params 应当写成 k=v;k=v，读不懂“${pair}”。`);
    return [unescape(key, PARAM, where), decodeValue(value!, where)] as const;
  });
  const params = Object.fromEntries(pairs);
  return Object.keys(params).length === pairs.length ? params : fail(where, 'params 里有重复的键。');
}
