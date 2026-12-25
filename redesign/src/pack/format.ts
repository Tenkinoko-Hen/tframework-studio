/** modulepack-3.0 的文件清单与列。写和读共用，格式说明见 docs/配置包格式.md。 */

export const SCHEMA = 'modulepack-3.0';
export const SCHEMA_21 = 'modulepack-2.1';

export const FILE = {
  manifest: 'ModulePack/manifest.json',
  components: 'ModulePack/Simulation/Components.tsv',
  connections: 'ModulePack/Simulation/Connections.tsv',
  rules: 'ModulePack/Simulation/Rules.tsv',
  overrides: 'ModulePack/Simulation/FaultOverrides.tsv',
  rig: 'ModulePack/Config/Rig.json',
  interaction: 'ModulePack/Config/Interaction.json',
  workflow: 'ModulePack/Config/Workflow.json',
  presentation: 'ModulePack/Config/Presentation.json',
  assessment: 'ModulePack/Config/Assessment.json',
  expected: 'ModulePack/Validation/ExpectedResults.json',
  trace: 'ModulePack/Validation/StandardTrace.json',
} as const;

/** 前半段是 2.1 就有的列，名称和顺序都不能动；3.0 的新列只加在末尾 */
export const COLUMNS = {
  components: ['id', 'name', 'zone', 'category', 'baseValue', 'valueType', 'meshId', 'side', 'cabinet', 'params'],
  connections: ['id', 'from', 'fromPort', 'to', 'toPort', 'kind'],
  rules: ['id', 'targetId', 'gateType', 'inputs', 'params', 'message'],
  overrides: ['faultId', 'targetId', 'value', 'faultCode', 'paramNote', 'params'],
} as const;

/** manifest 自己没有摘要，这几项在 Rig.json 里再写一份，读的时候互相核对 */
export const IDENTITY = ['projectId', 'projectName', 'projectVersion', 'rigId', 'rigRevision', 'coreVersion'] as const;

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // 浏览器只在 https 或 localhost 下提供 crypto.subtle
  if (!globalThis.crypto?.subtle) throw new Error('当前网页不是用 https 或 localhost 打开的，浏览器不提供 SHA-256，无法处理题目包。');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}
