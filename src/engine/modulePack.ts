import type {
  FaultScenario,
  ModulePackManifest,
  ProjectData,
  TrainingModule,
} from '../types/studio';
import {
  CORE_SOLVER_VERSION,
  STANDARD_RIG_ID,
  STANDARD_RIG_REVISION,
} from '../data/defaultProject';
import { solveProject } from './solver';
import { detectUnsafePayload } from './validator';

/* ================= CRC32 + Zero-Dependency ZIP Writer (STORE method 0) ================= */
const CRC_TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(files: Record<string, string>): Blob {
  const enc = new TextEncoder();
  const entries = Object.entries(files).map(([path, content]) => ({
    name: enc.encode(path),
    data: enc.encode(content),
  }));

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const crc = crc32(e.data);
    const lfh = new Uint8Array(30 + e.name.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, e.data.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, e.name.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(e.name, 30);

    const cdh = new Uint8Array(46 + e.name.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, e.data.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, e.name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(e.name, 46);

    localParts.push(lfh, e.data);
    centralParts.push(cdh);
    offset += lfh.length + e.data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [...localParts, ...centralParts, eocd].map((u) => {
    const copy = new Uint8Array(u.byteLength);
    copy.set(u);
    return copy.buffer;
  });
  return new Blob(blobParts, { type: 'application/zip' });
}

/**
 * Reads entries from a standard ZIP ArrayBuffer (supports STORE method 0 and DEFLATE method 8).
 */
export async function readZipEntries(buffer: ArrayBuffer): Promise<Record<string, string>> {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const dec = new TextDecoder('utf-8');
  const out: Record<string, string> = {};

  // Locate EOCD signature scanning from the tail
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('无效的 ZIP 文件：找不到中央目录结尾标识。');

  const count = dv.getUint16(eocdOffset + 10, true);
  let cdOff = dv.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < count; i++) {
    if (dv.getUint32(cdOff, true) !== 0x02014b50) throw new Error('ZIP 中央目录格式损坏。');
    const method = dv.getUint16(cdOff + 10, true);
    const compSize = dv.getUint32(cdOff + 20, true);
    const nameLen = dv.getUint16(cdOff + 28, true);
    const extraLen = dv.getUint16(cdOff + 30, true);
    const commentLen = dv.getUint16(cdOff + 32, true);
    const localOff = dv.getUint32(cdOff + 42, true);
    const name = dec.decode(bytes.subarray(cdOff + 46, cdOff + 46 + nameLen));

    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (!name.endsWith('/')) {
      if (method === 0) {
        out[name] = dec.decode(rawSlice);
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const copy = new Uint8Array(rawSlice.byteLength);
        copy.set(rawSlice);
        const stream = new Blob([copy.buffer]).stream().pipeThrough(ds);
        const ab = await new Response(stream).arrayBuffer();
        out[name] = dec.decode(ab);
      } else {
        throw new Error(`暂不支持 ZIP 压缩方式 method=${method}（${name}）。`);
      }
    }
    cdOff += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV/CRC digest when SubtleCrypto unavailable (e.g. non-HTTPS LAN)
  return `crc32:${crc32(data).toString(16).padStart(8, '0')}`;
}

export async function generateModulePackFiles(
  project: ProjectData,
  module: TrainingModule,
  targetFault?: FaultScenario
): Promise<{ files: Record<string, string>; manifest: ModulePackManifest; filename: string }> {
  const fault =
    targetFault ??
    project.faults.find((f) => f.id === module.sourceFaultIds[0]) ??
    project.faults[0];

  const simExpected = fault ? solveProject(project, fault.overrides) : solveProject(project, []);

  // Build TSV tables aligned with Section 8
  const componentsTsv = [
    ['id', 'name', 'zone', 'category', 'baseValue', 'valueType', 'meshId'].join('\t'),
    ...project.components.map((c) =>
      [c.id, c.name, c.zone, c.category, c.baseValue, c.valueType, c.modelBinding?.meshId ?? ''].join('\t')
    ),
  ].join('\n');

  const connectionsTsv = [
    ['id', 'from', 'fromPort', 'to', 'toPort', 'kind'].join('\t'),
    ...project.connections.map((e) => [e.id, e.from, e.fromPort, e.to, e.toPort, e.kind].join('\t')),
  ].join('\n');

  const rulesTsv = [
    ['id', 'targetId', 'gateType', 'inputs'].join('\t'),
    ...project.rules.map((r) => [r.id, r.targetId, r.gateType, r.inputs.join(',')].join('\t')),
  ].join('\n');

  const faultOverridesTsv = [
    ['faultId', 'targetId', 'value', 'faultCode', 'paramNote'].join('\t'),
    ...project.faults.flatMap((f) =>
      f.overrides.map((o) => [f.id, o.targetId, o.value, o.faultCode ?? 'force0', o.paramNote ?? ''].join('\t'))
    ),
  ].join('\n');

  const payloadFiles: Record<string, string> = {
    'ModulePack/Simulation/Components.tsv': componentsTsv,
    'ModulePack/Simulation/Connections.tsv': connectionsTsv,
    'ModulePack/Simulation/Rules.tsv': rulesTsv,
    'ModulePack/Simulation/FaultOverrides.tsv': faultOverridesTsv,
    'ModulePack/Config/Rig.json': JSON.stringify(
      {
        rigId: project.rigId,
        rigRevision: project.rigRevision,
        coreVersion: project.coreVersion,
        layoutPositions: Object.fromEntries(project.components.map((c) => [c.id, c.position])),
      },
      null,
      2
    ),
    'ModulePack/Config/Interaction.json': JSON.stringify(
      {
        allowedFaultComponents: project.components
          .filter((c) => c.allowedFaults.length > 0)
          .map((c) => ({ id: c.id, allowedFaults: c.allowedFaults })),
        supportedTools: ['multimeter'],
      },
      null,
      2
    ),
    'ModulePack/Config/Workflow.json': JSON.stringify(
      {
        moduleId: module.id,
        modes: module.modes,
        sourceFaultIds: module.sourceFaultIds,
        practiceSteps: module.practiceSteps,
      },
      null,
      2
    ),
    'ModulePack/Config/Presentation.json': JSON.stringify(module.learning, null, 2),
    'ModulePack/Config/Assessment.json': JSON.stringify(module.assessment, null, 2),
    'ModulePack/Validation/ExpectedResults.json': JSON.stringify(
      {
        note: 'expected 仅用于校验比对，不得作为求解输入或覆盖运行结果。',
        faultId: fault?.id ?? 'NORMAL',
        expected: fault?.expected ?? {},
        baselineSnapshot: simExpected.baselineValues,
        faultSnapshot: simExpected.values,
      },
      null,
      2
    ),
    'ModulePack/Validation/StandardTrace.json': JSON.stringify(
      {
        note: '标准操作验证序列（来自考核评分项绑定），不含临时试运行污染状态。',
        events: module.assessment.items.map((it) => ({
          itemId: it.id,
          name: it.name,
          action: it.matchAction ?? '',
          targetId: it.targetId ?? 'TASK',
          score: it.score,
        })),
      },
      null,
      2
    ),
    'ModulePack/project.studio.json': JSON.stringify(
      {
        ...project,
        validationTraces: [], // strip temporary traces from formal export snapshot
      },
      null,
      2
    ),
  };

  const fileDigests: Record<string, string> = {};
  for (const [k, v] of Object.entries(payloadFiles)) {
    fileDigests[k] = await sha256Hex(v);
  }

  const manifest: ModulePackManifest = {
    schemaVersion: 'modulepack-2.1',
    moduleId: module.id,
    moduleName: module.name,
    moduleVersion: module.version || '2.1',
    projectId: project.projectId,
    projectName: project.projectName,
    rigId: project.rigId,
    rigRevision: project.rigRevision,
    coreVersion: project.coreVersion,
    exportedAt: new Date().toISOString(),
    sharedDependencies: project.sharedDependencies,
    requiredCapabilities: project.requiredCapabilities,
    disclaimer: '本配置包供我方确定性构建工具（TFramework Builder）使用，当前网页原型不直接编译 EXE/APK。',
    fileDigests,
  };

  const allFiles: Record<string, string> = {
    'ModulePack/manifest.json': JSON.stringify(manifest, null, 2),
    ...payloadFiles,
  };

  const safeName = module.name.replace(/[\\/:*?"<>|]/g, '_');
  const filename = `${safeName}_V${module.version || '1.0'}.zip`;
  return { files: allFiles, manifest, filename };
}

export async function downloadModulePackZip(
  project: ProjectData,
  module: TrainingModule,
  targetFault?: FaultScenario
) {
  const { files, filename, manifest } = await generateModulePackFiles(project, module, targetFault);
  const blob = buildZipBlob(files);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { filename, manifest, fileCount: Object.keys(files).length };
}

export function downloadProjectConfigJSON(project: ProjectData) {
  const clean: ProjectData = {
    ...project,
    schemaVersion: 'tf-studio-2.1',
    validationTraces: [],
  };
  const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.projectId}_V${project.version}.studio.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function importPackageFile(
  file: File
): Promise<{ project: ProjectData; warnings: string[] }> {
  const warnings: string[] = [];
  let rawProject: unknown;

  if (file.name.toLowerCase().endsWith('.zip')) {
    const ab = await file.arrayBuffer();
    const entries = await readZipEntries(ab);
    const manifestText = entries['ModulePack/manifest.json'];
    const projText = entries['ModulePack/project.studio.json'];
    if (!manifestText || !projText) {
      throw new Error('配置包缺少 ModulePack/manifest.json 或 ModulePack/project.studio.json。');
    }
    const manifest = JSON.parse(manifestText) as ModulePackManifest;
    if (manifest.rigId !== STANDARD_RIG_ID || manifest.rigRevision !== STANDARD_RIG_REVISION) {
      warnings.push(
        `站体版本不匹配：包内为 ${manifest.rigId}@${manifest.rigRevision}，当前工作台标准模板为 ${STANDARD_RIG_ID}@${STANDARD_RIG_REVISION}，建议执行版本迁移核对。`
      );
    }
    if (manifest.coreVersion !== CORE_SOLVER_VERSION) {
      warnings.push(`求解核版本提示：包内 ${manifest.coreVersion}，当前预览 ${CORE_SOLVER_VERSION}。`);
    }
    // Verify digests (redline integrity check)
    for (const [path, digest] of Object.entries(manifest.fileDigests ?? {})) {
      if (entries[path] === undefined) {
        throw new Error(`配置包完整性校验失败：缺少文件 ${path}`);
      }
      const computed = await sha256Hex(entries[path]);
      if (computed !== digest) {
        throw new Error(`配置包完整性校验失败：${path} 哈希不匹配，文件可能被篡改。`);
      }
    }
    rawProject = JSON.parse(projText);
  } else {
    rawProject = JSON.parse(await file.text());
  }

  const unsafe = detectUnsafePayload(rawProject);
  if (unsafe) {
    throw new Error(`安全红线拦截：${unsafe}`);
  }

  const p = rawProject as Partial<ProjectData>;
  if (!p.projectId || !p.projectName || !Array.isArray(p.components) || !Array.isArray(p.connections) || !Array.isArray(p.faults)) {
    throw new Error('配置文件缺少必需字段（projectId / projectName / components / connections / faults）。');
  }
  if (p.rigId && p.rigId !== STANDARD_RIG_ID) {
    warnings.push(`模板 rigId (${p.rigId}) 与当前标准模板不同，请核对组件映射。`);
  }
  const normalized: ProjectData = {
    ...(p as ProjectData),
    schemaVersion: 'tf-studio-2.1',
    rigId: p.rigId ?? STANDARD_RIG_ID,
    rigRevision: p.rigRevision ?? STANDARD_RIG_REVISION,
    coreVersion: p.coreVersion ?? CORE_SOLVER_VERSION,
    sharedDependencies: Array.isArray(p.sharedDependencies) ? p.sharedDependencies : [],
    requiredCapabilities: Array.isArray(p.requiredCapabilities) ? p.requiredCapabilities : [],
    trainingModules: Array.isArray(p.trainingModules) ? p.trainingModules : [],
    validationTraces: Array.isArray(p.validationTraces) ? p.validationTraces : [],
  };
  return { project: normalized, warnings };
}
