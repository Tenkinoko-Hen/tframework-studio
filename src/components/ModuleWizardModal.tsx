import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  GraduationCap,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { solveProject } from '../engine/solver';
import { runFourExportChecks } from '../engine/validator';
import type {
  AssessmentItem,
  LearningContent,
  ProjectData,
  StepActionType,
  TrainingMode,
  TrainingModule,
  TrainingStep,
} from '../types/studio';

interface ModuleWizardModalProps {
  project: ProjectData;
  initialFaultId?: string;
  onClose: () => void;
  onGenerate: (mod: TrainingModule, openMode?: TrainingMode) => void;
}

const STEP_TITLES = [
  '选择故障',
  '选择模式',
  '学习内容',
  '练习步骤',
  '考核评分',
  '自动检查与生成',
];

const ACTION_OPTIONS: { action: StepActionType; condition: string }[] = [
  { action: '佩戴防护', condition: '已佩戴绝缘手套' },
  { action: '打开柜门', condition: '对应舱室门已打开' },
  { action: '观察仪表', condition: '已完成表计读数确认' },
  { action: '选择工具', condition: '已选用对应电压等级工具' },
  { action: '高压验电', condition: '完成 10kV 带电核验' },
  { action: '测量测点', condition: '完成 0.4kV 有效测量' },
  { action: '查看状态', condition: '状态核对完成' },
  { action: '判断故障', condition: '已提交根因判定' },
  { action: '操作开关', condition: '开关操作完成' },
  { action: '恢复故障', condition: '异常组件已复归' },
  { action: '确认恢复', condition: '复核表计与远动恢复' },
];

export function ModuleWizardModal(props: ModuleWizardModalProps) {
  const [step, setStep] = useState(0);

  const defaultFault =
    props.initialFaultId && props.initialFaultId !== 'NORMAL' && props.initialFaultId !== 'DRAFT'
      ? props.initialFaultId
      : props.project.faults[0]?.id ?? '';

  const [selectionMode, setSelectionMode] = useState<TrainingModule['selectionMode']>('single');
  const [selectedFaultIds, setSelectedFaultIds] = useState<string[]>(defaultFault ? [defaultFault] : []);
  const primaryFault = props.project.faults.find((f) => f.id === selectedFaultIds[0]) ?? props.project.faults[0];

  const [moduleName, setModuleName] = useState(
    primaryFault ? `远动箱变 · ${primaryFault.name}巡检模块` : '铁路电力远动箱变巡检模块'
  );
  const [moduleVersion, setModuleVersion] = useState('2.1');
  const [modes, setModes] = useState<TrainingMode[]>(['learning', 'practice', 'assessment']);

  const rootComp = useMemo(
    () => props.project.components.find((c) => c.id === primaryFault?.overrides[0]?.targetId),
    [props.project.components, primaryFault]
  );
  const isHvFault = rootComp?.voltageLevel === '10kV';

  const buildTemplateLearning = (): LearningContent => {
    const f = primaryFault;
    if (!f) {
      return {
        deviceIntro: `铁路电力远动箱变（${props.project.rigId}@${props.project.rigRevision}），含10kV高压室、10/0.4kV变压器室、0.4kV低压/ATS室与远动RTU。`,
        faultSummary: '未绑定故障场景。',
        normalStateText: '正常基线：M_TR=400V、LV_BUS=400V、M_SIG=400V、READY=1。',
        faultStateText: '无故障覆写。',
        affectedLinesText: '全部回路正常。',
        keyObjects: ['HV_BUS', 'T1', 'ATS', 'M_TR', 'M_SIG', 'READY'],
        cameraPreset: 'overview',
        caption: '可浏览远动箱变三舱结构及高低压巡检点。',
        resourceRef: 'RES-RAIL-BOXSUB-QCR928',
        knowledgePoints: ['高压室 101/102/103 构成手拉手贯通环网。', 'ATS 保障一级铁路信号负荷不断电。'],
      };
    }
    const sim = solveProject(props.project, f.overrides);
    const roots = f.overrides.map((o) => `${o.targetId}=${o.value}`).join('，');
    const cam: LearningContent['cameraPreset'] =
      rootComp?.zone === 'hv' ? 'hv' : rootComp?.zone === 'tr' ? 'tr' : 'lv';
    return {
      deviceIntro: `铁路电力远动箱变（${props.project.rigId}@${props.project.rigRevision}）：右舱 10kV 环网室（101/102/103）、中舱 10/0.4kV 变压器室、左舱 0.4kV 低压/ATS 双电源及远动 RTU。`,
      faultSummary: `${f.id}（${f.name}）：故障根因 ${roots}。${f.description}`,
      normalStateText: `正常基线：M_TR=${sim.baselineValues.M_TR ?? 0}V、LV_BUS=${sim.baselineValues.LV_BUS ?? 0}V、M_SIG=${sim.baselineValues.M_SIG ?? 0}V、READY=${sim.baselineValues.READY ?? 0}。`,
      faultStateText: `故障状态：TP_HV=${sim.values.TP_HV ?? 0}kV、M_TR=${sim.values.M_TR ?? 0}V、LV_BUS=${sim.values.LV_BUS ?? 0}V、M_SIG=${sim.values.M_SIG ?? 0}V、READY=${sim.values.READY ?? 0}。`,
      affectedLinesText: `直接影响：${Array.from(sim.directAffectedIds).join('、') || '无'}；间接影响：${Array.from(sim.indirectAffectedIds).join('、') || '无'}；未受影响分区：${sim.unaffectedZones.join('、') || '无'}。`,
      keyObjects: Array.from(new Set([...f.overrides.map((o) => o.targetId), 'M_TR', 'M_SIG', 'READY'])),
      cameraPreset: cam,
      caption: `请佩戴绝缘手套，选用正确电压等级工具（10kV验电器 / 0.4kV万用表）定位根因 ${f.overrides.map((o) => o.targetId).join('、')}。`,
      resourceRef: 'RES-RAIL-BOXSUB-QCR928',
      knowledgePoints: [
        `本次故障根因位于：${roots}。`,
        `10kV 高压带电间隔必须使用 10kV 验电器，0.4kV 低压回路使用数字万用表。`,
        `注意核对 ATS 备自投状态与 RTU 远动综合告警 READY 信号。`,
      ],
    };
  };

  const [learning, setLearning] = useState<LearningContent>(() => buildTemplateLearning());

  const targetOptions = useMemo(() => [
    { id: 'GLOVES', label: 'GLOVES · 绝缘手套' },
    { id: 'ELECTROSCOPE', label: 'ELECTROSCOPE · 10kV验电器' },
    { id: 'MULTIMETER', label: 'MULTIMETER · 低压万用表' },
    { id: 'DOOR_HV', label: 'DOOR_HV · 高压室柜门' },
    { id: 'DOOR_TR', label: 'DOOR_TR · 变压器室柜门' },
    { id: 'DOOR_LV', label: 'DOOR_LV · 低压室柜门' },
    { id: 'TASK', label: 'TASK · 巡检工单' },
    ...props.project.components.map((c) => ({ id: c.id, label: `${c.id} · ${c.name}` })),
  ], [props.project.components]);

  const [practiceSteps, setPracticeSteps] = useState<TrainingStep[]>(() => {
    const targetRoot = primaryFault?.overrides[0]?.targetId ?? 'FU103';
    const doorId = isHvFault ? 'DOOR_HV' : rootComp?.zone === 'tr' ? 'DOOR_TR' : 'DOOR_LV';
    const meterId = isHvFault || rootComp?.zone === 'tr' ? 'M_TR' : 'M_SIG';
    const toolId = isHvFault ? 'ELECTROSCOPE' : 'MULTIMETER';
    const probeTarget = isHvFault ? 'TP_HV' : targetRoot === 'ATS' ? 'TP_LV1' : 'TP_SIG';
    const probeAction: StepActionType = isHvFault ? '高压验电' : '测量测点';

    return [
      { id: 's-1', order: 1, targetId: 'GLOVES', targetLabel: '绝缘手套', action: '佩戴防护', hint: '点击佩戴高压绝缘手套', completionCondition: '已佩戴绝缘手套', scored: true, score: 10, guideTarget: 'GLOVES' },
      { id: 's-2', order: 2, targetId: doorId, targetLabel: doorId, action: '打开柜门', hint: '打开对应箱变舱室柜门', completionCondition: '对应舱室门已打开', scored: false, score: 0, guideTarget: doorId },
      { id: 's-3', order: 3, targetId: meterId, targetLabel: meterId, action: '观察仪表', hint: `观察表计 ${meterId} 读数`, completionCondition: '已完成表计读数确认', scored: true, score: 15, guideTarget: meterId },
      { id: 's-4', order: 4, targetId: toolId, targetLabel: toolId, action: '选择工具', hint: `选用 ${isHvFault ? '10kV验电器' : '低压万用表'}`, completionCondition: '已选用对应电压等级工具', scored: true, score: 15, guideTarget: toolId },
      { id: 's-5', order: 5, targetId: probeTarget, targetLabel: probeTarget, action: probeAction, hint: `对 ${probeTarget} 执行${probeAction}`, completionCondition: `完成 ${probeTarget} 检测`, scored: true, score: 20, guideTarget: probeTarget },
      { id: 's-6', order: 6, targetId: targetRoot, targetLabel: targetRoot, action: '判断故障', hint: `确认 ${targetRoot} 为异常根因`, completionCondition: '已提交根因判定', scored: true, score: 20, guideTarget: targetRoot },
      { id: 's-7', order: 7, targetId: targetRoot, targetLabel: targetRoot, action: '恢复故障', hint: `对 ${targetRoot} 执行模拟复归`, completionCondition: '异常组件已复归', scored: true, score: 20, guideTarget: targetRoot },
    ];
  });

  const [examName, setExamName] = useState(primaryFault ? `${primaryFault.name}巡检测量考核` : '远动箱变巡检测量考核');
  const [taskDescription, setTaskDescription] = useState('调度中心收到该远动箱变综合告警（READY=0）。请按安全规程佩戴防护、选用正确电压等级工具完成验电/测量、提交根因判定并模拟复归。');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [difficulty, setDifficulty] = useState<'简单' | '中等' | '困难'>(primaryFault?.difficulty ?? '简单');
  const [passScore, setPassScore] = useState(70);
  const [hideAnswers, setHideAnswers] = useState(true);
  const [violationRule, setViolationRule] = useState('严禁用低压万用表直测10kV高压部位；考核隐藏答案与提示；空卷0分；重复操作不重复得分。');
  const [assessmentItems, setAssessmentItems] = useState<AssessmentItem[]>(() => {
    const targetRoot = primaryFault?.overrides[0]?.targetId ?? 'FU103';
    const meterId = isHvFault || rootComp?.zone === 'tr' ? 'M_TR' : 'M_SIG';
    const toolId = isHvFault ? 'ELECTROSCOPE' : 'MULTIMETER';
    const probeTarget = isHvFault ? 'TP_HV' : targetRoot === 'ATS' ? 'TP_LV1' : 'TP_SIG';
    const probeAction = isHvFault ? '高压验电' : '测量测点';

    return [
      { id: 'item-1', name: '工单与安全防护确认', description: '确认工单或佩戴绝缘手套', score: 10, required: true, targetId: 'TASK', matchAction: 'confirm_task', alternativeAction: '佩戴防护', wrongFeedback: '未确认工单或佩戴安全防护。' },
      { id: 'item-2', name: '观察异常表计', description: `观察表计 ${meterId}`, score: 10, required: true, targetId: meterId, matchAction: '观察仪表', alternativeAction: '查看状态', wrongFeedback: `尚未检查表计 ${meterId}。` },
      { id: 'item-3', name: '选用匹配测量工具', description: `选用 ${toolId}`, score: 15, required: true, targetId: toolId, matchAction: '选择工具', wrongFeedback: '未选用匹配电压等级的验电/测量工具。' },
      { id: 'item-4', name: '完成关键测点检测', description: `检测 ${probeTarget}`, score: 20, required: true, targetId: probeTarget, matchAction: probeAction, wrongFeedback: `尚未检测关键测点 ${probeTarget}。` },
      { id: 'item-5', name: '正确识别异常组件', description: `判定根因组件 ${targetRoot}`, score: 20, required: true, targetId: targetRoot, matchAction: 'identify_fault', wrongFeedback: '异常组件识别错误。' },
      { id: 'item-6', name: '判断故障类型', description: '选择正确故障分类', score: 10, required: true, targetId: targetRoot, matchAction: 'identify_type', wrongFeedback: '故障类型判断错误。' },
      { id: 'item-7', name: '模拟复归操作', description: `恢复 ${targetRoot}`, score: 10, required: true, targetId: targetRoot, matchAction: '恢复故障', wrongFeedback: '尚未执行模拟复归。' },
      { id: 'item-8', name: '复核供电与远动恢复', description: `复核 ${meterId} 恢复 400V`, score: 5, required: true, targetId: meterId, matchAction: '确认恢复', wrongFeedback: '复归后未完成表计复核。' },
    ];
  });

  const totalScore = assessmentItems.reduce((sum, it) => sum + Number(it.score || 0), 0);

  const candidateModule: TrainingModule = useMemo(() => ({
    id: `MOD-${String(props.project.trainingModules.length + 1).padStart(2, '0')}-${primaryFault?.id ?? 'RAIL'}`,
    name: moduleName.trim() || '新建远动箱变培训模块',
    version: moduleVersion.trim() || '2.1',
    sourceFaultIds: selectedFaultIds,
    selectionMode,
    modes,
    learning,
    practiceSteps: practiceSteps.map((s, i) => ({ ...s, order: i + 1 })),
    assessment: {
      examName,
      taskDescription,
      durationMinutes,
      difficulty,
      totalScore: 100,
      passScore,
      hideAnswers,
      violationRule,
      items: assessmentItems,
    },
    validationPassed: false,
    createdAt: new Date().toLocaleString('zh-CN'),
  }), [
    props.project.trainingModules.length,
    primaryFault?.id,
    moduleName,
    moduleVersion,
    selectedFaultIds,
    selectionMode,
    modes,
    learning,
    practiceSteps,
    examName,
    taskDescription,
    durationMinutes,
    difficulty,
    passScore,
    hideAnswers,
    violationRule,
    assessmentItems,
  ]);

  const fourChecks = useMemo(
    () => runFourExportChecks(props.project, candidateModule, primaryFault),
    [props.project, candidateModule, primaryFault]
  );
  const allChecksPassed = fourChecks.every((c) => c.status === 'pass');

  const toggleFault = (id: string) => {
    if (selectionMode === 'single') setSelectedFaultIds([id]);
    else setSelectedFaultIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleMode = (m: TrainingMode) => {
    setModes((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  };

  const moveStep = (idx: number, delta: -1 | 1) => {
    const nxt = idx + delta;
    if (nxt < 0 || nxt >= practiceSteps.length) return;
    const arr = [...practiceSteps];
    const tmp = arr[idx];
    arr[idx] = arr[nxt];
    arr[nxt] = tmp;
    setPracticeSteps(arr.map((s, i) => ({ ...s, order: i + 1 })));
  };

  const handleGenerate = (openMode?: TrainingMode) => {
    if (!allChecksPassed) return;
    props.onGenerate(
      { ...candidateModule, id: `MOD-${Date.now().toString().slice(-5)}`, validationPassed: true },
      openMode
    );
  };

  return (
    <div className="cs-modal-backdrop">
      <div className="cs-modal" style={{ width: 920, height: '84vh' }}>
        <div className="cs-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <GraduationCap size={17} />
            <span>转为培训模块（六步配置向导）</span>
          </div>
          <button type="button" className="cs-icon-btn" style={{ color: '#fff' }} onClick={props.onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="cs-stepper">
          {STEP_TITLES.map((title, idx) => (
            <button
              key={title}
              type="button"
              className={`cs-step-pill ${step === idx ? 'active' : step > idx ? 'done' : ''}`}
              onClick={() => setStep(idx)}
            >
              <span className="num">{idx + 1}</span>
              <span>{title}</span>
            </button>
          ))}
        </div>

        <div className="cs-modal-body">
          {step === 0 && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 10, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>培训模块名称</label>
                  <input className="cs-input" value={moduleName} onChange={(e) => setModuleName(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>模块版本</label>
                  <input className="cs-input mono" value={moduleVersion} onChange={(e) => setModuleVersion(e.target.value)} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                {(
                  [
                    ['single', '单一故障'],
                    ['multi', '多个独立故障'],
                    ['combined', '已验证组合故障'],
                    ['random', '故障池随机抽题'],
                  ] as [TrainingModule['selectionMode'], string][]
                ).map(([k, label]) => (
                  <button key={k} type="button" className={`cs-btn sm ${selectionMode === k ? 'primary' : ''}`} onClick={() => setSelectionMode(k)}>
                    {label}
                  </button>
                ))}
              </div>

              <table className="cs-table" style={{ border: '1px solid var(--cs-border)' }}>
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>选择</th>
                    <th style={{ width: 78 }}>编号</th>
                    <th>故障名称</th>
                    <th style={{ width: 74 }}>难度</th>
                    <th>正式根因配置</th>
                    <th style={{ width: 80 }}>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {props.project.faults.map((f) => {
                    const checked = selectedFaultIds.includes(f.id);
                    return (
                      <tr key={f.id} className={checked ? 'selected' : ''} onClick={() => toggleFault(f.id)}>
                        <td><input type={selectionMode === 'single' ? 'radio' : 'checkbox'} checked={checked} onChange={() => {}} /></td>
                        <td className="mono" style={{ fontWeight: 700 }}>{f.id}</td>
                        <td>{f.name}</td>
                        <td><span className="cs-badge muted">{f.difficulty}</span></td>
                        <td className="mono" style={{ color: 'var(--cs-fault)' }}>{f.overrides.map((o) => `${o.targetId}=${o.value}`).join(', ')}</td>
                        <td>{f.verified ? <span className="cs-badge normal">已验证</span> : <span className="cs-badge warn">待验证</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {step === 1 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {(
                [
                  ['learning', '学习模式', '面向初学学员：远动箱变三舱认知、ATS自投原理、正常与故障对照及三维字幕讲解。'],
                  ['practice', '练习模式', '面向实操训练：安全防护、开舱门、10kV验电/0.4kV万用表分步提示与高亮引导。'],
                  ['assessment', '考核模式', '面向结业测评：倒计时、隐藏答案提示、工具电压等级安全互锁、证据计分与成绩冻结。'],
                ] as [TrainingMode, string, string][]
              ).map(([m, title, desc]) => {
                const active = modes.includes(m);
                return (
                  <label
                    key={m}
                    style={{
                      border: `2px solid ${active ? 'var(--cs-primary)' : 'var(--cs-border)'}`,
                      background: active ? 'var(--cs-primary-soft)' : 'var(--cs-sheet)',
                      borderRadius: 6,
                      padding: 14,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                      <input type="checkbox" checked={active} onChange={() => toggleMode(m)} />
                      <span>{title}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--cs-text-muted)', lineHeight: 1.6 }}>{desc}</div>
                  </label>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--cs-text-muted)' }}>基于当前远动箱变故障求解结果生成确定性说明模板，支持人工补充。</span>
                <button type="button" className="cs-btn sm primary" onClick={() => setLearning(buildTemplateLearning())}>
                  <FileText size={12} />
                  <span>重新预填模板</span>
                </button>
              </div>
              <div className="cs-kv-grid" style={{ gridTemplateColumns: '110px 1fr', gap: '8px 12px' }}>
                <label className="cs-kv-label">箱变结构介绍</label>
                <textarea className="cs-textarea" rows={2} value={learning.deviceIntro} onChange={(e) => setLearning({ ...learning, deviceIntro: e.target.value })} />
                <label className="cs-kv-label">故障与备投现象</label>
                <textarea className="cs-textarea" rows={2} value={learning.faultSummary} onChange={(e) => setLearning({ ...learning, faultSummary: e.target.value })} />
                <label className="cs-kv-label">正常运行状态</label>
                <input className="cs-input" value={learning.normalStateText} onChange={(e) => setLearning({ ...learning, normalStateText: e.target.value })} />
                <label className="cs-kv-label">故障状态</label>
                <input className="cs-input" value={learning.faultStateText} onChange={(e) => setLearning({ ...learning, faultStateText: e.target.value })} />
                <label className="cs-kv-label">关联影响范围</label>
                <input className="cs-input" value={learning.affectedLinesText} onChange={(e) => setLearning({ ...learning, affectedLinesText: e.target.value })} />
                <label className="cs-kv-label">观察机位/规程</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <select className="cs-select" value={learning.cameraPreset} onChange={(e) => setLearning({ ...learning, cameraPreset: e.target.value as LearningContent['cameraPreset'] })}>
                    <option value="overview">箱变全景视角</option>
                    <option value="hv">右舱：10kV高压室</option>
                    <option value="tr">中舱：10/0.4kV变压器室</option>
                    <option value="lv">左舱：0.4kV低压/ATS/RTU室</option>
                  </select>
                  <input className="cs-input mono" placeholder="规程资源引用编号" value={learning.resourceRef ?? ''} onChange={(e) => setLearning({ ...learning, resourceRef: e.target.value })} />
                </div>
                <label className="cs-kv-label">字幕说明</label>
                <input className="cs-input" value={learning.caption} onChange={(e) => setLearning({ ...learning, caption: e.target.value })} />
                <label className="cs-kv-label">知识点（每行一条）</label>
                <textarea className="cs-textarea" rows={3} value={learning.knowledgePoints.join('\n')} onChange={(e) => setLearning({ ...learning, knowledgePoints: e.target.value.split('\n').filter(Boolean) })} />
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--cs-text-muted)' }}>
                  使用<strong>下拉步骤模板</strong>编排巡检流程（含绝缘手套、10kV验电器、0.4kV万用表及各舱室组件）。
                </span>
                <button
                  type="button"
                  className="cs-btn sm primary"
                  onClick={() =>
                    setPracticeSteps((prev) => [
                      ...prev,
                      {
                        id: `s-${Date.now()}`,
                        order: prev.length + 1,
                        targetId: 'M_TR',
                        targetLabel: 'M_TR',
                        action: '观察仪表',
                        hint: '请观察目标表计当前电压读数',
                        completionCondition: '已完成表计读数确认',
                        scored: false,
                        score: 0,
                        guideTarget: 'M_TR',
                      },
                    ])
                  }
                >
                  <Plus size={12} />
                  <span>新增步骤</span>
                </button>
              </div>

              <table className="cs-table" style={{ border: '1px solid var(--cs-border)' }}>
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>顺序</th>
                    <th style={{ width: 185 }}>操作对象</th>
                    <th style={{ width: 108 }}>操作类型</th>
                    <th style={{ width: 136 }}>目标条件</th>
                    <th>引导提示</th>
                    <th style={{ width: 82 }}>排序/删</th>
                  </tr>
                </thead>
                <tbody>
                  {practiceSteps.map((s, idx) => (
                    <tr key={s.id}>
                      <td className="mono" style={{ fontWeight: 700 }}>{String(idx + 1).padStart(2, '0')}</td>
                      <td>
                        <select
                          className="cs-select"
                          style={{ padding: '2px 4px', fontSize: 11.5 }}
                          value={s.targetId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPracticeSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, targetId: val, targetLabel: val, guideTarget: val } : x)));
                          }}
                        >
                          {targetOptions.map((opt) => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                        </select>
                      </td>
                      <td>
                        <select
                          className="cs-select"
                          style={{ padding: '2px 4px', fontSize: 11.5 }}
                          value={s.action}
                          onChange={(e) => {
                            const act = e.target.value as StepActionType;
                            const cond = ACTION_OPTIONS.find((o) => o.action === act)?.condition ?? '操作完成';
                            setPracticeSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, action: act, completionCondition: cond } : x)));
                          }}
                        >
                          {ACTION_OPTIONS.map((o) => <option key={o.action} value={o.action}>{o.action}</option>)}
                        </select>
                      </td>
                      <td>
                        <input
                          className="cs-input"
                          style={{ padding: '2px 5px', fontSize: 11.5 }}
                          value={s.completionCondition}
                          onChange={(e) => setPracticeSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, completionCondition: e.target.value } : x)))}
                        />
                      </td>
                      <td>
                        <input
                          className="cs-input"
                          style={{ padding: '2px 5px', fontSize: 11.5 }}
                          value={s.hint}
                          onChange={(e) => setPracticeSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, hint: e.target.value } : x)))}
                        />
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 1 }}>
                          <button type="button" className="cs-icon-btn" title="上移" onClick={() => moveStep(idx, -1)}><ArrowUp size={12} /></button>
                          <button type="button" className="cs-icon-btn" title="下移" onClick={() => moveStep(idx, 1)}><ArrowDown size={12} /></button>
                          <button
                            type="button"
                            className="cs-icon-btn"
                            title="删除"
                            onClick={() => setPracticeSteps((prev) => prev.filter((_, i) => i !== idx).map((x, i) => ({ ...x, order: i + 1 })))}
                          >
                            <Trash2 size={12} style={{ color: 'var(--cs-fault)' }} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {step === 4 && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px 160px', gap: 10, marginBottom: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--cs-text-muted)' }}>考试名称</label>
                  <input className="cs-input" value={examName} onChange={(e) => setExamName(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--cs-text-muted)' }}>时长（分钟）</label>
                  <input type="number" min={5} max={120} className="cs-input" value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 15)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: 'var(--cs-text-muted)' }}>及格分 / 难度</label>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <input type="number" min={0} max={100} className="cs-input" value={passScore} onChange={(e) => setPassScore(Number(e.target.value) || 60)} />
                    <select className="cs-select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as '简单' | '中等' | '困难')}>
                      <option value="简单">简单</option>
                      <option value="中等">中等</option>
                      <option value="困难">困难</option>
                    </select>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginBottom: 8, alignItems: 'center' }}>
                <input className="cs-input" placeholder="考核任务描述" value={taskDescription} onChange={(e) => setTaskDescription(e.target.value)} />
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', fontSize: 12 }}>
                  <input type="checkbox" checked={hideAnswers} onChange={(e) => setHideAnswers(e.target.checked)} />
                  隐藏答案和提示
                </label>
              </div>
              <input className="cs-input" style={{ marginBottom: 10 }} placeholder="违章规则" value={violationRule} onChange={(e) => setViolationRule(e.target.value)} />

              <table className="cs-table" style={{ border: '1px solid var(--cs-border)' }}>
                <thead>
                  <tr>
                    <th>评分项</th>
                    <th style={{ width: 100 }}>绑定动作</th>
                    <th style={{ width: 76, textAlign: 'right' }}>分值</th>
                    <th style={{ width: 52, textAlign: 'center' }}>必要</th>
                    <th>错误反馈</th>
                  </tr>
                </thead>
                <tbody>
                  {assessmentItems.map((it, idx) => (
                    <tr key={it.id}>
                      <td style={{ fontWeight: 600 }}>{it.name}</td>
                      <td className="mono" style={{ fontSize: 10.5, color: 'var(--cs-text-muted)' }}>{it.matchAction ?? '未绑定'}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="cs-input mono"
                          style={{ textAlign: 'right', padding: '2px 5px' }}
                          value={it.score}
                          onChange={(e) => setAssessmentItems((prev) => prev.map((x, i) => (i === idx ? { ...x, score: Math.max(0, Number(e.target.value) || 0) } : x)))}
                        />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input type="checkbox" checked={it.required} onChange={(e) => setAssessmentItems((prev) => prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)))} />
                      </td>
                      <td>
                        <input className="cs-input" style={{ padding: '2px 5px', fontSize: 11.5 }} value={it.wrongFeedback} onChange={(e) => setAssessmentItems((prev) => prev.map((x, i) => (i === idx ? { ...x, wrongFeedback: e.target.value } : x)))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className={`cs-alert-box ${totalScore === 100 ? 'success' : 'error'}`} style={{ marginTop: 10 }}>
                {totalScore === 100 ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                <div>
                  <strong>当前总分：{totalScore} / 100</strong>
                  {totalScore !== 100 && <span> — 分值必须严格等于 100 才可通过自检并生成。</span>}
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>独立干净会话四项自检（不沿用当前试运行状态）</div>
              {fourChecks.map((chk) => (
                <div
                  key={chk.id}
                  className={`cs-alert-box ${chk.status === 'pass' ? 'success' : chk.status === 'fail' ? 'error' : 'warn'}`}
                  style={{ marginBottom: 8 }}
                >
                  {chk.status === 'pass' ? (
                    <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : chk.status === 'fail' ? (
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : (
                    <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  )}
                  <div>
                    <div>
                      <strong>{chk.title}</strong> · {chk.status === 'pass' ? '通过' : chk.status === 'fail' ? '未通过' : '尚未验证'}
                    </div>
                    <div style={{ fontSize: 12 }}>{chk.summary}</div>
                    <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>{chk.details.join(' ｜ ')}</div>
                  </div>
                </div>
              ))}

              <div className="cs-info-box" style={{ marginTop: 12 }}>
                <div className="cs-kv-grid">
                  <span className="cs-kv-label">模块名称/版本</span><span>{moduleName} (v{moduleVersion})</span>
                  <span className="cs-kv-label">关联故障</span><span className="mono">{selectedFaultIds.join(', ') || '无'}</span>
                  <span className="cs-kv-label">标准站体模板</span><span className="mono">{props.project.rigId}@{props.project.rigRevision}</span>
                  <span className="cs-kv-label">步骤 / 评分</span><span className="mono">{practiceSteps.length} 步 / {totalScore} 分</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="cs-modal-footer">
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="cs-btn" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ChevronLeft size={13} />
              <span>上一步</span>
            </button>
            <button type="button" className="cs-btn" onClick={() => setStep((s) => Math.min(5, s + 1))} disabled={step === 5}>
              <span>下一步</span>
              <ChevronRight size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cs-btn" onClick={props.onClose}>取消</button>
            {step === 5 && (
              <>
                <button type="button" className="cs-btn" disabled={!allChecksPassed} onClick={() => handleGenerate(modes[0] ?? 'learning')}>
                  生成并立即预览
                </button>
                <button type="button" className="cs-btn primary" disabled={!allChecksPassed} onClick={() => handleGenerate()}>
                  {allChecksPassed ? '生成培训模块' : '自检未通过'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
