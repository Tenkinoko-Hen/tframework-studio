import type { TrainingKernel } from './contract.ts';
import { createTsKernel } from './ts/index.ts';
import { fromWire, toWire } from './wire.ts';

/**
 * 换内核只改这一个函数。接 C# 时：
 *
 *   const { dotnet } = await import(new URL('kernel/_framework/dotnet.js', document.baseURI).href);
 *   const { getAssemblyExports, runMain } = await dotnet.create();
 *   await runMain('TFramework.Kernel.dll', []);
 *   const exports = await getAssemblyExports('TFramework.Kernel.dll');
 *   return fromWire(exports.TFramework.Kernel.Interop);
 *
 * 工程怎么建、文件放哪里，见 docs/内核接口.md 的“换内核”。
 * 地址栏加 ?kernel=wire 会让参考内核也走一遍字符串边界，效果应当完全相同。
 */
export async function loadKernel(): Promise<TrainingKernel> {
  const kernel = createTsKernel();
  const wire = typeof location !== 'undefined' && new URLSearchParams(location.search).get('kernel') === 'wire';
  return wire ? fromWire(toWire(kernel)) : kernel;
}

export type * from './contract.ts';
