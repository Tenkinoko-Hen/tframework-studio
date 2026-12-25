import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Snapshot, TrainingKernel } from '../src/kernel/contract.ts';
import { createTsKernel } from '../src/kernel/ts/index.ts';
import { fromWire, toWire } from '../src/kernel/wire.ts';
import { GOLDEN_DIR, merge, type GoldenCase } from '../tools/golden.ts';

/**
 * 对任意内核回放黄金用例。接入 C# 后不用改这个文件：
 *
 *   KERNEL=路径/适配器.ts node --test tests/golden.test.ts
 *
 * 适配器默认导出一个返回 TrainingKernel（或其 Promise）的函数。
 */
const kernels: [string, TrainingKernel][] = [
  ['参考内核', createTsKernel()],
  ['字符串边界', fromWire(toWire(createTsKernel()))],
];
if (process.env.KERNEL) {
  const adapter = (await import(pathToFileURL(resolve(process.env.KERNEL)).href)) as { default: () => TrainingKernel | Promise<TrainingKernel> };
  kernels.push([process.env.KERNEL, await adapter.default()]);
}

const cases = readdirSync(GOLDEN_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f): [string, GoldenCase] => [f, JSON.parse(readFileSync(new URL(f, GOLDEN_DIR), 'utf8'))]);

/** 这些数组只表示“有哪些”，先后不算数 */
const SETS = new Set(['rulesOut', 'unresolved', 'separatedBy', 'indistinct', 'rootDevices']);
/** 电压和表计读数允许差 1，其余数值必须相等 */
const VOLTS = /\.(volts\.\d|reading\.value)$/;

function differences(want: unknown, got: unknown, path: string): string[] {
  if (Array.isArray(want) && Array.isArray(got)) {
    const isSet = SETS.has(path.slice(path.lastIndexOf('.') + 1));
    const [a, b] = isSet ? [want.toSorted(), got.toSorted()] : [want, got];
    if (a.length !== b.length) return [`${path} 应有 ${a.length} 项，实际 ${b.length} 项：${JSON.stringify(got)}`];
    return a.flatMap((v, i) => differences(v, b[i], `${path}.${i}`));
  }
  if (isObject(want) && isObject(got)) {
    return [...new Set([...Object.keys(want), ...Object.keys(got)])].flatMap((key) => {
      const at = `${path}.${key}`;
      if (!(key in got)) return [`${at} 缺少，应为 ${JSON.stringify(want[key])}`];
      if (!(key in want)) return [`${at} 不该出现，实际 ${JSON.stringify(got[key])}`];
      return differences(want[key], got[key], at);
    });
  }
  if (typeof want === 'number' && typeof got === 'number' && Math.abs(want - got) <= (VOLTS.test(path) ? 1 : 0)) return [];
  return want === got ? [] : [`${path} 应为 ${JSON.stringify(want)}，实际 ${JSON.stringify(got)}`];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 过一遍 JSON，参考内核里值为 undefined 的字段就和 C# 一样是“没有这个字段” */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** 编号和版本号由内核自己定，不与黄金值比较 */
const content = <T extends object>(value: T) => ({ ...value, sessionId: '', version: 0 });
/** 时间一直在走，单独变化不要求升版本号 */
const still = (s: Snapshot) => JSON.stringify({ ...content(s), timeMs: 0, clock: '' });

/** 回放一个用例。第一处不一致就停：后面的差异多半是它引起的。 */
function replay(kernel: TrainingKernel, golden: GoldenCase) {
  const id = kernel.createSession(structuredClone(golden.request));
  let want: Snapshot | null = null;
  let last: Snapshot | null = null;
  for (const [i, step] of golden.steps.entries()) {
    const result = step.action && plain(kernel.dispatch(id, step.action));
    const got = plain(kernel.getSnapshot(id));
    want = merge(want, step.snapshot);

    const wrong = [
      ...(result ? differences(content(step.result!), content(result), 'result') : []),
      ...differences(content(want), content(got), 'snapshot'),
    ];
    if (got.sessionId !== id) wrong.push(`snapshot.sessionId 应为 ${id}，实际 ${got.sessionId}`);
    if (result && result.version !== got.version) wrong.push(`result.version 是 ${result.version}，快照却是 ${got.version}`);
    if (last && last.version === got.version && still(last) !== still(got)) wrong.push('快照内容变了，版本号没有变');
    last = got;

    const more = wrong.length > 8 ? `\n  ……另有 ${wrong.length - 8} 处` : '';
    assert.ok(!wrong.length, `第 ${i} 步 ${JSON.stringify(step.action)}\n  ${wrong.slice(0, 8).join('\n  ')}${more}`);
  }
  kernel.dispose(id);
}

for (const [label, kernel] of kernels) {
  for (const [file, golden] of cases) test(`${label} ${file} ${golden.name}`, () => replay(kernel, golden));

  test(`${label} 会话互不影响，释放后不能再用`, () => {
    const { request } = cases[0]![1];
    const [a, b] = [kernel.createSession(request), kernel.createSession(request)];
    assert.notEqual(a, b);
    const before = plain(kernel.getSnapshot(b));
    kernel.dispatch(a, { type: 'operate', deviceId: 'QF101', to: 'open' });
    assert.deepEqual(plain(kernel.getSnapshot(b)), before);
    kernel.dispose(a);
    kernel.dispose(a);
    assert.throws(() => kernel.getSnapshot(a));
    assert.throws(() => kernel.dispatch(a, { type: 'skipTimers' }));
    assert.deepEqual(plain(kernel.getSnapshot(b)), before);
    kernel.dispose(b);
  });
}
