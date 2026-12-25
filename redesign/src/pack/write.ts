import type { Analysis } from '../kernel/contract.ts';
import { ATS_CONDITIONS, FAULTS } from '../station/faults.ts';
import type { Project, Question } from '../station/project.ts';
import { overridesOf } from '../station/question.ts';
import { CABINETS, CORE_VERSION, RIG_ID, RIG_REVISION } from '../station/station.ts';
import { COLUMNS, FILE, SCHEMA, sha256 } from './format.ts';
import { readPack } from './read.ts';
import { encodeParams, writeTsv } from './tsv.ts';
import { writeZip } from './zip.ts';

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function tables({ station, questions }: Project): Record<string, string> {
  return {
    [FILE.components]: writeTsv(COLUMNS.components, station.components.map((c) => ({ ...c, params: encodeParams(c.params) }))),
    [FILE.connections]: writeTsv(COLUMNS.connections, station.connections),
    [FILE.rules]: writeTsv(COLUMNS.rules, station.rules.map((r) => ({ ...r, inputs: r.inputs.join(','), params: encodeParams(r.params) }))),
    [FILE.overrides]: writeTsv(COLUMNS.overrides, questions.flatMap(overridesOf).map((o) => ({ ...o, params: encodeParams(o.params) }))),
  };
}

/** 接收方只拿到 faultCode，含义和可选参数在这里查 */
const interaction = {
  faults: Object.entries(FAULTS).flatMap(([deviceId, options]) =>
    options.map(({ code, label, effect, value, remedy, params = [], defaults = {} }) => ({
      deviceId, faultCode: code, label, effect, value, remedy, params, defaults,
    })),
  ),
  conditions: ATS_CONDITIONS,
  supportedTools: ['gloves', 'electroscope', 'multimeter'],
};

/** 字段逐个挑出来写，界面临时挂在题目上的东西（试运行、选中状态等）就进不了包 */
const configs = ({ questions }: Project): Record<string, unknown> => ({
  [FILE.interaction]: interaction,
  [FILE.workflow]: { questions: questions.map(({ id, modes, hints }) => ({ id, modes, hints })) },
  [FILE.presentation]: { questions: questions.map(({ id, title, ticket, explanation }) => ({ id, title, ticket, explanation })) },
  [FILE.assessment]: {
    questions: questions.map(({ id, minutes, passScore, scoring }) => ({
      id, minutes, passScore,
      scoring: scoring.map(({ id, name, description, score, required, kind, testId, wrongFeedback }) => ({
        id, name, description, score, required, kind, testId, wrongFeedback,
      })),
    })),
  },
});

function validation(questions: Question[], analyses: Record<string, Analysis>): Record<string, unknown> {
  const solved = questions.map((q) => {
    const analysis = analyses[q.id];
    if (!analysis) throw new Error(`题目 ${q.id}《${q.title}》还没有分析结果，不能导出。`);
    return { q, analysis };
  });
  const pick = (a: Analysis, key: 'normal' | 'now', all = true) =>
    Object.fromEntries(a.observations.filter((o) => all || o.changed).map((o) => [o.testId, o[key]]));
  return {
    [FILE.expected]: {
      note: '只用于核对：换一个内核重算同一道题，结果应当与这里一致。不得作为求解输入。',
      questions: solved.map(({ q, analysis: a }) => ({
        faultId: q.id, causeId: a.causeId, headline: a.headline,
        expected: pick(a, 'now', false), baselineSnapshot: pick(a, 'normal'), faultSnapshot: pick(a, 'now'),
      })),
    },
    [FILE.trace]: {
      note: '能排除其他原因的最少证据，按顺序执行。只用于核对，不是学员的操作记录。',
      questions: solved.map(({ q, analysis: a }) => ({
        faultId: q.id,
        confusable: a.confusable.map(({ causeId, label }) => ({ causeId, label })),
        events: a.keyTests.map(({ testId, label, now, rulesOut }) => ({ testId, label, now, rulesOut })),
        indistinct: a.indistinct,
      })),
    },
  };
}

export async function buildPack(
  project: Project,
  analyses: Record<string, Analysis>,
  exportedAt: string,
): Promise<{ filename: string; bytes: Uint8Array; files: Record<string, string> }> {
  const identity = {
    projectId: project.id, projectName: project.name, projectVersion: project.version,
    rigId: RIG_ID, rigRevision: RIG_REVISION, coreVersion: CORE_VERSION,
  };
  const content: Record<string, string> = {
    ...tables(project),
    [FILE.rig]: json({ ...identity, cabinets: CABINETS }),
    ...Object.fromEntries(Object.entries({ ...configs(project), ...validation(project.questions, analyses) }).map(([path, v]) => [path, json(v)])),
  };
  const enc = new TextEncoder();
  const fileDigests: Record<string, string> = {};
  for (const [path, text] of Object.entries(content)) fileDigests[path] = await sha256(enc.encode(text));

  const files = { [FILE.manifest]: json({ schemaVersion: SCHEMA, ...identity, exportedAt, fileDigests }), ...content };
  const bytes = writeZip(files);
  // 交出去之前自己先读一遍：对方读不了的包，宁可现在就报错
  await readPack(bytes);

  const name = project.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  return { filename: `${name || project.id}.ModulePack.zip`, bytes, files };
}
