import type { Assist, Params, ScoreItem } from '../kernel/contract.ts';
import { makeOverride } from '../station/faults.ts';
import type { Project, Question } from '../station/project.ts';
import { DEFAULT_SCORING, newQuestion } from '../station/question.ts';
import { deviceName, STATION } from '../station/station.ts';
import { filled, list, lookup, record, show, testIds, text, unique } from './check.ts';

/**
 * 2.1 配置包 → 3.0 工程。2.1 导入时以 project.studio.json 为准，这里也只读它。
 *
 * 2.1 用逻辑 0/1 强制设备输出，3.0 按设备的真实动作求解，两边不可能逐项相等。
 * 原则是保住旧题的现场现象；保不住的地方写进 notes，由老师决定，不悄悄改。
 */

export const PROJECT_21 = 'ModulePack/project.studio.json';
const RIG_21 = 'RIG-RAIL-BOXSUB-10KV';

/** 编号有变的设备。两块馈线电压表在 3.0 没有了，改为在同一处端子上测量 */
const RENAMED: Record<string, string> = {
  SRC_BAK: 'HV_IN2',
  QF_SIG: 'QF_NI2', TP_SIG: 'TP_NI2', L_SIG: 'L_NI2', M_SIG: 'TP_NI2',
  QF_AUX: 'QF_NI1', M_AUX: 'TP_NI1',
};
const deviceOf = (id: string) => lookup(RENAMED, id) ?? id;
/** 旧文字里夹着设备编号，学员照着去找会找不到，一并换掉 */
const OLD_ID = new RegExp(`\\b(?:${Object.keys(RENAMED).join('|')})\\b`, 'g');
const updateIds = (s: string) => s.replace(OLD_ID, deviceOf);

/* ---------- 故障 ---------- */

interface Target {
  code: string;
  params?: Params;
  backupDead?: boolean;
  /** 给老师：与旧版现象不同、或做了假设的地方 */
  remark?: string;
  /** 给学员：旧讲解里会与现场对不上的地方，补在讲解末尾 */
  correction?: string;
}

const FORCE0: Record<string, Target> = {
  HV_IN: { code: 'line_dead' },
  SRC_BAK: {
    code: 'line_dead',
    remark: '3.0 的综合正常灯会看备用电源，备用停电时它也会灭；旧版不看。',
    correction: '综合正常灯两路电源都看，备用停电时它也会灭。',
  },
  QF101: { code: 'tripped' },
  QF102: { code: 'tripped' },
  QF103: { code: 'tripped' },
  FU103: {
    code: 'blown',
    params: { phases: 'ABC', striker: 'stuck' },
    remark: '按三相都熔断、撞针没有联跳负荷开关处理，这样熔断器上口仍然有电，和旧版一致。',
  },
  T1: {
    code: 'overtemp',
    remark: '3.0 里变压器超温会跳开变出负荷开关，熔断器上口也就没有电；旧版里那里仍有 10 kV。',
    correction: '温控器动作会跳开变出负荷开关，所以熔断器上口也没有电。',
  },
  Q401: {
    code: 'tripped',
    remark: '3.0 的综合正常灯会看双切主用输入，断路器跳闸时它会灭；旧版不看。',
    correction: '断路器跳闸后双切主用输入没有电，综合正常灯会灭。',
  },
  ATS: {
    code: 'jam_II',
    backupDead: true,
    remark:
      '旧版的“双切完全没有输出”在 3.0 里没有对应的单一故障，改为“机构卡在备用侧，同时备用线路停电”。'
      + '现场仍是主用有电、母线和负载全停，要修的也仍是双切；不同的是备用线路这时没有电，会自动列在工单下面。',
    correction: '双切卡在备用侧，而备用线路正停着电，所以主用虽然有电，也送不到母线。',
  },
  QF_SIG: {
    code: 'tripped',
    remark: '3.0 的综合正常灯不看馈线，只停通信这一路时它不会灭；旧版会灭。',
    correction: '综合正常灯不看馈线，只停通信这一路时它不会灭。',
  },
  QF_AUX: { code: 'tripped' },
  RTU: { code: 'offline' },
};

type Converted =
  | { patch: Pick<Question, 'fault' | 'backupDead'>; remark: string; correction: string }
  | { problem: string };

function convertFault(fault: Record<string, unknown> | undefined): Converted {
  if (!fault) return { problem: '旧包里找不到它引用的故障' };
  const rows = list(fault.overrides, '旧包的故障设置').map((x) => {
    const { targetId, value, faultCode, paramNote } = record(x, '旧包的故障设置');
    return { id: text(targetId, '旧包故障设置的 targetId'), value, faultCode, note: typeof paramNote === 'string' ? paramNote.trim() : '' };
  });
  for (const { id, value, faultCode } of rows) {
    if (faultCode === 'force1' || value === 1) return { problem: `${id} 设的是“触点粘连（恒为 1）”，3.0 没有对应的故障` };
    if (!lookup(FORCE0, id)) return { problem: `3.0 里 ${id} 不能设故障` };
  }
  // 备用线路停电在 3.0 可以当已知条件，所以允许它和另一处故障同时存在
  const ids = [...new Set(rows.map((o) => o.id))];
  const roots = ids.length > 1 ? ids.filter((id) => id !== 'SRC_BAK') : ids;
  const [root] = roots;
  if (!root) return { problem: '旧包里没有设具体的故障设备' };
  if (roots.length > 1) return { problem: `旧包同时设了 ${roots.join('、')} 几处故障，3.0 每道题最多一处` };
  const { code, params, backupDead = ids.length > 1, remark = '', correction = '' } = FORCE0[root]!;
  const paramNote = rows.map((o) => o.note).filter(Boolean).join('；');
  const remarks = [
    remark,
    ids.length > 1 && '旧题同时停掉的备用线路，在 3.0 改成已知条件，学员一开始就知道。',
    rows.some((o) => o.faultCode === 'param_drop') && '旧题选的是“定值失配误熔断”，3.0 不分是不是误熔断，一律按熔断处理。',
    paramNote && `原来的参数备注“${paramNote}”跟着故障保留，3.0 的界面不显示它。`,
  ];
  return { patch: { fault: { ...makeOverride(deviceOf(root), code, params), paramNote }, backupDead }, remark: remarks.filter(Boolean).join(''), correction };
}

/* ---------- 不能泄露答案的文字 ---------- */

/** 旧标题和旧提示里常常直接写着答案，这些词出现就算 */
const ANSWER: Record<string, RegExp> = {
  line_dead: /线路停电|(进线|贯通|备用).{0,4}(失压|停电|异常)/,
  tripped: /跳闸|分闸|拒合/,
  blown: /熔断|熔丝/,
  overtemp: /超温|变压器故障|绕组/,
  jam_II: /卡死|卡涩|拒动|拒投/,
  offline: /通信中断|通道中断|通信异常|掉线/,
};

type Card = [title: string, ticket: string];
const TRANSFERRED: Card = ['负载有电，双切却在备用侧', '综合正常灯灭了，负载没有断电，双切投到了备用侧。请查清主用侧为什么没有供电。'];
/** 主用侧同样的故障，备用又停着电，双切就没有地方可切 */
const BLACKOUT: Card = ['负载全停了', '全站负载断电，主用电源灯也灭了。请查清主用侧为什么没有供电。'];
/** 只说现象的标题和工单，按故障所在设备选 */
const SYMPTOM: Record<string, Card> = {
  QF102: ['下一座箱变没有电', '下一座箱变报告一级贯通来电侧没有电，本站供电正常。请查清是不是本站的问题。'],
  HV_IN2: ['负载正常，综合正常灯却灭了', '综合正常灯灭了，负载没有断电，双切也仍在主用侧。请查清原因。'],
  ATS: ['主用有电，负载却全停了', '全站负载断电，但主用电源灯亮着。请查清原因。'],
  QF_NI1: ['只有空调停电', '空调停了，通信设备和直放站正常。请查清原因。'],
  QF_NI2: ['只有通信设备停电', '通信设备停了，空调和直放站正常。请查清原因。'],
  RTU: ['调度收不到这座箱变的信号', '调度收不到这座箱变的信号，现场负载没有断电。请查清原因。'],
};

/** 这几处故障在 3.0 不影响综合正常灯。2.1 向导给每个模块的默认工单却都写着“综合告警” */
const READY_STAYS_ON = ['QF102', 'QF_NI1', 'QF_NI2'];

/** 用来认出直接说出答案的话。老师写的文字里新旧编号都可能出现，两个都查 */
function answerOf(fault: Question['fault']): RegExp {
  if (!fault) return /(?!)/;
  const old = Object.keys(FORCE0).find((id) => deviceOf(id) === fault.targetId)!;
  return new RegExp(`${ANSWER[fault.faultCode]!.source}|\\b(?:${old}|${fault.targetId})\\b`);
}

/** 新界面不显示编号，旧文里的编号换成名称。ATS、RTU 是现场的通用叫法，留着 */
const NAMES = new Map(STATION.components.filter((c) => !['ATS', 'RTU'].includes(c.id)).map((c) => [c.id, deviceName(c.id)]));
const spellOut = (s: string): string =>
  s
    .replace(/\bREADY\s*=\s*([01])/g, (_, v) => `综合正常灯${v === '1' ? '亮' : '灭'}`)
    .replace(/ ?\b[A-Z][A-Z0-9_]*\b ?/g, (word) => (NAMES.has(word.trim()) ? `「${NAMES.get(word.trim())}」` : word));

function convertHints(steps: Record<string, unknown>[], answer: RegExp): string[] {
  return steps
    // 3.0 的变出柜门有闭锁，带电开门要记违规，不能再提示学员先开柜门
    .filter((s) => s.action !== '打开柜门')
    .map((s) =>
      updateIds(text(s.hint, '旧包的练习提示'))
        // 括号里常写着“故障时读数是多少”，那是要学员自己测出来的
        .replace(/[（(][^（()）]*[）)]/g, (s) => (s.includes('故障时') ? '' : s))
        .split(/(?<=[。；！？])/)
        .filter((sentence) => !answer.test(sentence))
        .join('')
        .trim(),
    )
    .filter(Boolean)
    .map(spellOut);
}

/* ---------- 评分 ---------- */

/** 旧评分项的动作 → 3.0 评分类别；观察和测量另行处理，查不到的都算取证 */
const KIND: Record<string, ScoreItem['kind']> = {
  confirm_task: 'safety', 佩戴防护: 'safety',
  identify_fault: 'conclusion', identify_type: 'conclusion', 判断故障: 'conclusion',
  恢复故障: 'restore', 确认恢复: 'restore',
};
const PREFIX: Record<string, string[]> = {
  观察仪表: ['look', 'probe'], 查看状态: ['look', 'probe'], 测量测点: ['probe'], 高压验电: ['hv'],
};
const TESTS = testIds(STATION);

/** from 是并进来的旧评分项的名称 */
type Merged = { item: ScoreItem; from: string[] };

function convertScoring(items: Record<string, unknown>[]): Merged[] | null {
  const merged = new Map<string, Merged>();
  for (const s of items) {
    const score = Number(s.score);
    const action = String(s.matchAction);
    const testId = lookup(PREFIX, action)?.map((p) => `${p}:${deviceOf(String(s.targetId))}`).find((id) => TESTS.has(id));
    const words = (key: string) => spellOut(updateIds(typeof s[key] === 'string' ? s[key] : ''));
    const kind = testId ? 'observe' : (lookup(KIND, action) ?? 'evidence');
    const known = merged.get(testId ?? kind);
    if (known) {
      // 观察项也会合并：旧版的馈线表和馈线测点在 3.0 是同一处测量
      known.item.score += score;
      known.from.push(words('name'));
      continue;
    }
    const item: ScoreItem = testId
      ? { id: testId, name: words('name'), description: words('description'), score, required: Boolean(s.required), kind, testId, wrongFeedback: words('wrongFeedback') }
      : { ...DEFAULT_SCORING.find((base) => base.kind === kind)!, score };
    merged.set(testId ?? kind, { item, from: [words('name')] });
  }
  const scoring = [
    ...DEFAULT_SCORING.flatMap((base) => merged.get(base.kind) ?? []),
    ...[...merged.values()].filter((m) => m.item.kind === 'observe'),
  ];
  const valid = scoring.every(({ item }) => Number.isInteger(item.score) && item.score >= 0);
  return valid && scoring.reduce((n, { item }) => n + item.score, 0) === 100 ? scoring : null;
}

/* ---------- 工程 ---------- */

const MODES: Record<string, Assist> = { learning: 'learn', practice: 'practice', assessment: 'exam' };

const whole = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return n >= min && n <= max ? n : fallback;
};

const paragraphs = (...parts: unknown[]): string =>
  spellOut(updateIds(parts.flat().filter((s): s is string => typeof s === 'string' && s.trim() !== '').join('\n')));

const GENERAL = [
  '站体换成了 3.0 的双电源箱变：综合贯通侧现在有自己的高压柜、变压器和低压总进线。旧包的接线、规则和挪动过的图元位置不再使用。',
  '旧包的“信号馈线”对应现在的通信馈线（QF_NI2），“综合照明动力”对应空调馈线（QF_NI1）。这两路原来的电压表没有了，改为在馈线端子（TP_NI2、TP_NI1）上用万用表测。',
  '讲解和提示沿用旧文，只把设备编号换成了名称，按钮的叫法还是旧界面的，请过一遍再用。旧文里的 400 V 是线电压；在 3.0 里测相对地，主用约 231 V，备用约 226 V。',
  '3.0 没有对应位置、没有带过来的内容：工程说明，工程和模块的版本号；故障的类别、难度和预期值，以及被模块引用的故障自己的说明；设备介绍、正常与故障状态说明、关键设备、字幕、镜头和资源编号；练习步骤的完成条件；考核名称、难度和违规说明；评分项的替代动作（做了也能得分的另一个动作）；合并掉的评分项的说明和答错提示。',
];

export function migrate21(source: unknown): { project: Project; notes: string[] } {
  const old = record(source, 'project.studio.json');
  if (old.rigId !== RIG_21) throw new Error(`这个旧包属于站体 ${show(old.rigId)}，只能迁移 ${RIG_21} 的包。`);
  const rows = list(old.faults, '旧包的故障列表').map((x) => record(x, '旧包的故障')).map((f) => [text(f.id, '旧包的故障编号'), f] as const);
  unique(rows.map(([id]) => id), '旧包的故障列表');
  const faults = new Map(rows);
  const modules = list(old.trainingModules ?? [], '旧包的培训模块').map((x) => record(x, '旧包的培训模块'));
  const notes = [...GENERAL];
  const questions: Question[] = [];
  const add = (patch: Partial<Question> & { ticket: string }) => {
    const q = newQuestion(`Q${String(questions.length + 1).padStart(2, '0')}`, patch);
    questions.push(q);
    return q;
  };
  const explain = (correction: string, ...parts: unknown[]) => paragraphs(...parts, correction && `以现场为准：${correction}`);
  const symptom = ({ fault, backupDead }: Pick<Question, 'fault' | 'backupDead'>) => SYMPTOM[fault!.targetId] ?? (backupDead ? BLACKOUT : TRANSFERRED);

  const used = new Set<string>();
  for (const m of modules) {
    const name = filled(m.name, '旧包的培训模块名称');
    const [first, ...rest] = list(m.sourceFaultIds, `旧包模块《${name}》的故障`).map(String);
    const learning = record(m.learning, `旧包模块《${name}》的学习内容`);
    const exam = record(m.assessment, `旧包模块《${name}》的考核`);
    const converted = convertFault(faults.get(first ?? ''));
    if (first) used.add(first);
    const { patch, remark, correction } = 'patch' in converted ? converted : { patch: { fault: null, backupDead: false }, remark: '', correction: '' };

    const answer = answerOf(patch.fault);
    const leaks = answer.test(name);
    const items = list(exam.items, `旧包模块《${name}》的评分`).map((x) => record(x, `旧包模块《${name}》的评分`));
    const scoring = convertScoring(items);
    const modes = [...new Set(list(m.modes, `旧包模块《${name}》的模式`).flatMap((x) => lookup(MODES, x) ?? []))];
    const steps = list(m.practiceSteps, `旧包模块《${name}》的练习步骤`).map((x) => record(x, `旧包模块《${name}》的练习步骤`));
    const q = add({
      ...patch,
      title: leaks ? symptom(patch)[0] : spellOut(updateIds(name)),
      ticket: spellOut(updateIds(text(exam.taskDescription, `旧包模块《${name}》的任务说明`))),
      minutes: whole(exam.durationMinutes, 1, 600, 15),
      passScore: whole(exam.passScore, 0, 100, 70),
      ...(modes.length && { modes }),
      ...(scoring && { scoring: scoring.map((s) => s.item) }),
      hints: convertHints(steps, answer),
      explanation: explain(correction, learning.faultSummary, learning.affectedLinesText, learning.knowledgePoints),
    });
    const nth = `第 ${questions.length} 题`;

    notes.push(`${nth}：来自模块《${name}》${q.fault ? `，故障设在${deviceName(q.fault.targetId)}` : ''}。${remark}`);
    if ('problem' in converted) notes.push(`${nth}：${converted.problem}。题目的文字和评分留着，故障空着，请重新选一个再用。标题、工单和提示没有筛过，可能写着答案。`);
    if (leaks) notes.push(`${nth}：原来的名字里写着答案，学员一眼就能看到，标题改成了《${q.title}》。`);
    if (answer.test(text(exam.taskDescription, ''))) notes.push(`${nth}：工单里好像写着答案，没有替你改，请看一眼。`);
    if (!q.backupDead && READY_STAYS_ON.includes(q.fault?.targetId ?? '') && /READY|综合告警|综合正常灯/.test(q.ticket)) {
      notes.push(`${nth}：工单里提到了综合告警，但这处故障在 3.0 不会让综合正常灯熄灭，学员到场会对不上，请改工单。`);
    }
    if (q.hints.join() !== steps.map((s) => spellOut(updateIds(String(s.hint))).trim()).filter(Boolean).join()) {
      notes.push(`${nth}：${steps.length} 条练习步骤留下 ${q.hints.length} 条作提示，去掉了直接说出答案的话，以及让学员打开柜门的（3.0 带电时柜门闭锁，硬开算违规）。`);
    }
    notes.push(
      scoring
        ? `${nth}：评分按 3.0 重新归类：${scoring.map(({ item, from }) => `${item.name} ${item.score} 分${from.join() === item.name ? '' : `（原“${from.join('”“')}”）`}`).join('、')}。`
        : `${nth}：旧评分合计不是 100 分，或者有小数、负数，改用 3.0 的默认评分。`,
    );
    const changed = [
      q.minutes !== exam.durationMinutes && `时限 ${show(exam.durationMinutes)} 改成 ${q.minutes} 分钟`,
      q.passScore !== exam.passScore && `及格线 ${show(exam.passScore)} 改成 ${q.passScore} 分`,
      !modes.length && '没有选模式，改成三种都开放',
    ].filter(Boolean);
    if (changed.length) notes.push(`${nth}：旧包有几项取值 3.0 用不了：${changed.join('、')}。`);
    if (rest.length) notes.push(`${nth}：旧模块还引用了 ${rest.join('、')}。3.0 每道题一处故障，其余已启用的各自成题。`);
  }

  for (const [id, f] of faults) {
    if (used.has(id)) continue;
    const name = typeof f.name === 'string' && f.name.trim() ? f.name : '未命名';
    if (!f.enabled) {
      notes.push(`旧包里停用的故障 ${id}《${name}》没有转成题目。`);
      continue;
    }
    const converted = convertFault(f);
    if ('problem' in converted) {
      notes.push(`故障 ${id}《${name}》没有转成题目：${converted.problem}。`);
      continue;
    }
    const [title, ticket] = symptom(converted.patch);
    add({ ...converted.patch, title, ticket, explanation: explain(converted.correction, f.description) });
    notes.push(`第 ${questions.length} 题：来自单独的故障 ${id}《${name}》，标题和工单按现象重写，评分用默认的，还没有提示。${converted.remark}`);
  }

  if (!questions.length) throw new Error('旧包里没有能转成题目的内容。');
  return {
    project: {
      id: filled(old.projectId, '旧包的工程编号'),
      name: filled(old.projectName, '旧包的工程名称'),
      version: '3.0',
      station: STATION,
      questions,
    },
    notes,
  };
}
