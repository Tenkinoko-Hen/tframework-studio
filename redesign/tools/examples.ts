/** 生成 examples/ 下的两个示例包：node tools/examples.ts */
import { copyFileSync, writeFileSync } from 'node:fs';
import type { Analysis } from '../src/kernel/contract.ts';
import { createTsKernel } from '../src/kernel/ts/index.ts';
import { buildPack } from '../src/pack/write.ts';
import { createProject } from '../src/station/project.ts';
import { sessionRequest } from '../src/station/question.ts';

/** 写死时间，重新生成时字节不变，仓库里不会出现无意义的改动 */
const EXPORTED_AT = '2026-12-25T00:00:00.000Z';
const example = (name: string) => new URL(`../examples/${name}.ModulePack.zip`, import.meta.url);

const project = createProject();
const kernel = createTsKernel();
const analyses: Record<string, Analysis> = {};
for (const q of project.questions) {
  const id = kernel.createSession(sessionRequest(q, 'teacher', 'learn', project.station));
  for (const e of kernel.dispatch(id, { type: 'analyze' }).events) if (e.type === 'analysis') analyses[q.id] = e.analysis;
  kernel.dispose(id);
}

const { bytes } = await buildPack(project, analyses, EXPORTED_AT);
writeFileSync(example('负载有电-双切在备用侧'), bytes);
copyFileSync(new URL('../tests/v21.ModulePack.zip', import.meta.url), example('旧版2.1-高压熔断器巡检'));
