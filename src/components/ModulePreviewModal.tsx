import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Flag,
  GraduationCap,
  Play,
  RotateCcw,
  Sliders,
  X,
} from 'lucide-react';
import { solveProject } from '../engine/solver';
import { evaluateAssessmentEvidence, type ScoringEvent } from '../engine/validator';
import type {
  FaultOverride,
  InspectionTool,
  ProjectData,
  TrainingMode,
  TrainingModule,
  TrainingStep,
} from '../types/studio';
import { Substation3D } from './Substation3D';

interface ModulePreviewModalProps {
  project: ProjectData;
  module: TrainingModule;
  initialMode: TrainingMode;
  onClose: () => void;
}

export function ModulePreviewModal({ project, module, initialMode, onClose }: ModulePreviewModalProps) {
  const [mode, setMode] = useState<TrainingMode>(
    module.modes.includes(initialMode) ? initialMode : module.modes[0] ?? 'learning'
  );

  const sourceFault = project.faults.find((f) => f.id === module.sourceFaultIds[0]);
  const [overrides, setOverrides] = useState<FaultOverride[]>(() =>
    sourceFault ? sourceFault.overrides.map((o) => ({ ...o })) : []
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<InspectionTool>('none');
  const [wearingGloves, setWearingGloves] = useState(false);
  const [measurementRecords, setMeasurementRecords] = useState<{ point: string; result: string; time: string }[]>([]);

  useEffect(() => {
    setOverrides(sourceFault ? sourceFault.overrides.map((o) => ({ ...o })) : []);
    setSelectedId(null);
    setActiveTool('none');
    setWearingGloves(false);
    setMeasurementRecords([]);
  }, [mode, sourceFault?.id]);

  const sim = useMemo(() => solveProject(project, overrides), [project, overrides]);

  // Learning walkthrough
  const [showFaultInLearn, setShowFaultInLearn] = useState(true);
  useEffect(() => {
    if (mode !== 'learning') return;
    if (showFaultInLearn && sourceFault) setOverrides(sourceFault.overrides.map((o) => ({ ...o })));
    else setOverrides([]);
  }, [mode, showFaultInLearn, sourceFault?.id]);

  // Practice
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set());
  const [practiceFeedback, setPracticeFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Assessment
  const [timeLeftSec, setTimeLeftSec] = useState(module.assessment.durationMinutes * 60);
  const [submitted, setSubmitted] = useState(false);
  const [evidenceEvents, setEvidenceEvents] = useState<ScoringEvent[]>([]);
  const [evidenceLog, setEvidenceLog] = useState<{ detail: string; time: string }[]>([]);
  const [taskConfirmed, setTaskConfirmed] = useState(false);
  const [chosenFaultTarget, setChosenFaultTarget] = useState('');
  const [chosenFaultType, setChosenFaultType] = useState('');

  useEffect(() => {
    if (mode !== 'assessment' || submitted) return;
    const t = setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          setSubmitted(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [mode, submitted]);

  const scoreResult = useMemo(
    () => evaluateAssessmentEvidence(module.assessment.items, evidenceEvents),
    [module.assessment.items, evidenceEvents]
  );

  const pushEvidence = (action: string, targetId: string, detail: string) => {
    if (submitted) return;
    setEvidenceEvents((prev) => [...prev, { action, targetId }]);
    setEvidenceLog((prev) => [{ detail, time: new Date().toLocaleTimeString('zh-CN') }, ...prev]);
  };

  const handle3DEvent = (targetId: string, targetLabel: string, action: TrainingStep['action'], detail: string) => {
    if (action === '高压验电' || action === '测量测点' || action === '观察仪表') {
      setMeasurementRecords((prev) => [
        { point: targetId, result: detail, time: new Date().toLocaleTimeString('zh-CN') },
        ...prev.slice(0, 14),
      ]);
    }

    if (mode === 'practice') {
      const cur = module.practiceSteps[practiceIdx];
      if (cur) {
        if (cur.targetId === targetId && (cur.action === action || cur.action === '判断故障' || cur.action === '查看状态')) {
          setCompletedSteps((prev) => new Set(prev).add(cur.id));
          setPracticeFeedback({ kind: 'success', text: `已完成步骤 ${practiceIdx + 1}：${cur.action}（${targetLabel}）` });
          if (practiceIdx < module.practiceSteps.length - 1) setPracticeIdx(practiceIdx + 1);
        } else if (targetId !== cur.targetId && !targetId.startsWith('DOOR_')) {
          setPracticeFeedback({ kind: 'error', text: `当前步骤目标为 ${cur.targetId}（${cur.action}），提示：${cur.hint}` });
        }
      }
    }
    if (mode === 'assessment' && !submitted) {
      pushEvidence(action, targetId, detail);
      if (action === '观察仪表' && overrides.length === 0) {
        pushEvidence('确认恢复', targetId, `复归后复核表计 ${targetId} 读数`);
      }
    }
  };

  const handleRestoreRoot = (targetId: string) => {
    if (submitted) return;
    setOverrides((prev) => prev.filter((o) => o.targetId !== targetId));
    handle3DEvent(targetId, targetId, '恢复故障', `模拟复归组件 ${targetId}`);
    if (mode === 'practice') {
      const cur = module.practiceSteps[practiceIdx];
      if (cur?.action === '恢复故障' && cur.targetId === targetId) {
        setCompletedSteps((prev) => new Set(prev).add(cur.id));
        setPracticeFeedback({ kind: 'success', text: `已将 ${targetId} 复归至正常！` });
        if (practiceIdx < module.practiceSteps.length - 1) setPracticeIdx(practiceIdx + 1);
      }
    }
  };

  const handleSubmitDiagnosis = () => {
    if (submitted) return;
    const realRoot = sourceFault?.overrides[0]?.targetId ?? '';
    if (chosenFaultTarget === realRoot && realRoot) {
      pushEvidence('identify_fault', realRoot, `正确识别异常组件：${chosenFaultTarget}`);
    } else {
      setEvidenceLog((prev) => [{ detail: `提交异常组件判定：${chosenFaultTarget || '未选择'}（不正确）`, time: new Date().toLocaleTimeString('zh-CN') }, ...prev]);
    }
    if (chosenFaultType && sourceFault && chosenFaultType === sourceFault.category) {
      pushEvidence('identify_type', realRoot, `正确判断故障类型：${chosenFaultType}`);
    }
  };

  const formatTimer = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const curPractice = mode === 'practice' ? module.practiceSteps[practiceIdx] : undefined;

  return (
    <div className="cs-learner-shell">
      <div className="cs-learner-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <GraduationCap size={17} style={{ color: '#93c5fd' }} />
          <strong style={{ fontSize: 13.5 }}>{module.name}</strong>
          <span className="cs-badge info" style={{ background: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.2)', color: '#e2ecf7' }}>
            Runtime 巡检测量预览
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {(
            [
              ['learning', '学习模式', <BookOpen key="l" size={13} />],
              ['practice', '练习模式', <Sliders key="p" size={13} />],
              ['assessment', '考核模式', <ClipboardCheck key="a" size={13} />],
            ] as [TrainingMode, string, React.ReactNode][]
          ).map(([m, label, icon]) => (
            <button
              key={m}
              type="button"
              disabled={!module.modes.includes(m)}
              className={`cs-btn sm ${mode === m ? 'primary' : ''}`}
              style={{
                background: mode === m ? '#1769d2' : 'rgba(255,255,255,0.08)',
                color: '#fff',
                borderColor: mode === m ? '#3b82f6' : 'rgba(255,255,255,0.2)',
              }}
              onClick={() => setMode(m)}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}

          {mode === 'assessment' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 6, padding: '3px 9px', borderRadius: 4, background: 'rgba(234,148,12,0.25)', color: '#fde68a' }}>
              <Clock size={13} />
              <span className="mono" style={{ fontWeight: 700 }}>{formatTimer(timeLeftSec)}</span>
            </div>
          )}

          <button
            type="button"
            className="cs-btn sm"
            style={{ marginLeft: 6, background: 'rgba(220,65,65,0.28)', color: '#fee2e2', borderColor: 'rgba(248,155,155,0.4)' }}
            onClick={onClose}
          >
            <X size={13} />
            <span>退出预览</span>
          </button>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
          <Substation3D
            components={project.components}
            sim={sim}
            selectedId={selectedId}
            focusRequest={null}
            highlightTargetId={
              mode === 'learning' ? module.learning.keyObjects[0] : mode === 'practice' ? curPractice?.guideTarget : null
            }
            activeTool={activeTool}
            wearingGloves={wearingGloves}
            onChangeTool={setActiveTool}
            onToggleGloves={setWearingGloves}
            onSelectComponent={(id) => {
              setSelectedId(id);
              if (mode === 'practice' && curPractice?.targetId === id && curPractice.action === '判断故障') {
                handle3DEvent(id, id, '判断故障', `选中组件 ${id}`);
              }
            }}
            onRecordEvent={handle3DEvent}
          />
          {mode === 'learning' && (
            <div style={{ position: 'absolute', left: 16, right: 16, bottom: 72, background: 'rgba(16,42,69,0.9)', color: '#f8fafc', padding: '8px 14px', borderRadius: 5, fontSize: 12.5, borderLeft: '3px solid #38bdf8', zIndex: 20 }}>
              字幕提示：{module.learning.caption}
            </div>
          )}
        </div>

        <aside style={{ width: 368, background: '#fff', borderLeft: '1px solid var(--cs-border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {mode === 'learning' && (
            <div className="cs-scroll" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <strong style={{ fontSize: 14 }}>学习讲解</strong>
                {sourceFault && (
                  <button type="button" className={`cs-btn sm ${showFaultInLearn ? 'danger' : 'primary'}`} onClick={() => setShowFaultInLearn(!showFaultInLearn)}>
                    <Play size={11} />
                    <span>{showFaultInLearn ? '切回正常对照' : '显示故障状态'}</span>
                  </button>
                )}
              </div>
              <div className="cs-info-box" style={{ marginBottom: 8 }}><strong>箱变三舱结构：</strong>{module.learning.deviceIntro}</div>
              <div className="cs-info-box" style={{ marginBottom: 8 }}><strong>故障与备自投：</strong>{module.learning.faultSummary}</div>
              <div className="cs-alert-box success" style={{ marginBottom: 6 }}><div><strong>正常：</strong>{module.learning.normalStateText}</div></div>
              <div className="cs-alert-box warn" style={{ marginBottom: 8 }}><div><strong>故障：</strong>{module.learning.faultStateText}</div></div>
              <div className="cs-info-box" style={{ marginBottom: 10 }}><strong>关联影响：</strong>{module.learning.affectedLinesText}</div>
              <strong style={{ fontSize: 12.5 }}>核心知识点</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, lineHeight: 1.7 }}>
                {module.learning.knowledgePoints.map((kp, i) => <li key={i}>{kp}</li>)}
              </ul>
            </div>
          )}

          {mode === 'practice' && (
            <div className="cs-scroll" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 14 }}>巡检练习步骤引导</strong>
                <span className="cs-badge info mono">{completedSteps.size} / {module.practiceSteps.length}</span>
              </div>
              <div style={{ height: 6, background: '#dfe6ee', borderRadius: 3, overflow: 'hidden', marginBottom: 12 }}>
                <div style={{ height: '100%', width: `${(completedSteps.size / Math.max(1, module.practiceSteps.length)) * 100}%`, background: 'var(--cs-normal)', transition: 'width 0.25s' }} />
              </div>
              {practiceFeedback && (
                <div className={`cs-alert-box ${practiceFeedback.kind === 'error' ? 'error' : 'success'}`} style={{ marginBottom: 8 }}>
                  <div>{practiceFeedback.text}</div>
                </div>
              )}
              {module.practiceSteps.map((s, idx) => {
                const done = completedSteps.has(s.id);
                const active = idx === practiceIdx;
                return (
                  <div
                    key={s.id}
                    onClick={() => setPracticeIdx(idx)}
                    style={{
                      padding: 9,
                      marginBottom: 7,
                      borderRadius: 5,
                      border: `1px solid ${active ? 'var(--cs-primary)' : done ? '#a6dfc9' : 'var(--cs-border)'}`,
                      background: active ? 'var(--cs-primary-soft)' : done ? 'var(--cs-normal-soft)' : '#fafbfd',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                      <span style={{ fontWeight: 600 }}>{idx + 1}. {s.action} · <span className="mono">{s.targetId}</span></span>
                      {done && <CheckCircle2 size={14} style={{ color: '#0e7251' }} />}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--cs-text-muted)' }}>{s.hint}</div>
                  </div>
                );
              })}
              {selectedId && overrides.some((o) => o.targetId === selectedId) && (
                <button type="button" className="cs-btn primary" style={{ width: '100%', marginTop: 8 }} onClick={() => handleRestoreRoot(selectedId)}>
                  <RotateCcw size={13} />
                  <span>模拟复归选中组件 ({selectedId})</span>
                </button>
              )}
            </div>
          )}

          {mode === 'assessment' && (
            <div className="cs-scroll" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 14 }}>{module.assessment.examName}</strong>
                <span className={`cs-badge ${submitted ? 'normal' : 'warn'}`}>{submitted ? '已交卷冻结' : '考核中'}</span>
              </div>
              <div className="cs-info-box" style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>考核任务（隐藏答案与根因）</div>
                <div>{module.assessment.taskDescription}</div>
                <div style={{ marginTop: 5, fontSize: 11, color: 'var(--cs-text-muted)' }}>{module.assessment.violationRule}</div>
              </div>

              {!submitted ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                    <button
                      type="button"
                      className={`cs-btn ${taskConfirmed ? '' : 'primary'}`}
                      disabled={taskConfirmed}
                      onClick={() => {
                        setTaskConfirmed(true);
                        pushEvidence('confirm_task', 'TASK', '确认接收远动箱变巡检工单');
                      }}
                    >
                      <CheckCircle2 size={13} />
                      <span>{taskConfirmed ? '已确认巡检工单' : '1. 确认接收巡检工单'}</span>
                    </button>

                    <div className="cs-info-box">
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>2. 提交故障诊断判定</div>
                      <select className="cs-select" style={{ marginBottom: 6 }} value={chosenFaultTarget} onChange={(e) => setChosenFaultTarget(e.target.value)}>
                        <option value="">-- 请选择异常组件 --</option>
                        {project.components.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}
                      </select>
                      <select className="cs-select" style={{ marginBottom: 6 }} value={chosenFaultType} onChange={(e) => setChosenFaultType(e.target.value)}>
                        <option value="">-- 请选择故障类型 --</option>
                        <option value="保护器件故障">保护器件故障</option>
                        <option value="开关机构故障">开关机构故障</option>
                        <option value="ATS切换故障">ATS切换故障</option>
                        <option value="变压器故障">变压器故障</option>
                        <option value="远动控制故障">远动控制故障</option>
                        <option value="贯通进线故障">贯通进线故障</option>
                        <option value="备用电源故障">备用电源故障</option>
                      </select>
                      <button type="button" className="cs-btn sm primary" style={{ width: '100%' }} onClick={handleSubmitDiagnosis}>
                        提交诊断结论
                      </button>
                    </div>

                    <div className="cs-info-box">
                      <div style={{ fontWeight: 600, marginBottom: 6 }}>3. 模拟复归选中组件</div>
                      <button type="button" className="cs-btn sm" style={{ width: '100%' }} disabled={!selectedId} onClick={() => selectedId && handleRestoreRoot(selectedId)}>
                        <RotateCcw size={12} />
                        <span>{selectedId ? `执行模拟复归：${selectedId}` : '请先在3D场景选中组件'}</span>
                      </button>
                    </div>

                    {/* 巡检测量记录单 (`记录单` from uploaded photo!) */}
                    <div className="cs-info-box">
                      <div style={{ fontWeight: 600, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <ClipboardList size={13} />
                        <span>巡检测量记录单 ({measurementRecords.length})</span>
                      </div>
                      {measurementRecords.length === 0 ? (
                        <div style={{ fontSize: 11, color: 'var(--cs-text-muted)' }}>使用 10kV验电器 / 万用表 / 观察表计后自动记入记录单。</div>
                      ) : (
                        <div style={{ maxHeight: 88, overflowY: 'auto', fontSize: 11 }}>
                          {measurementRecords.map((r, i) => (
                            <div key={i} style={{ padding: '2px 0', borderBottom: '1px solid #edf2f7' }}>
                              <span className="mono">{r.time}</span> · {r.result}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <button type="button" className="cs-btn danger" style={{ width: '100%' }} onClick={() => setSubmitted(true)}>
                    <Flag size={13} />
                    <span>交卷并冻结成绩</span>
                  </button>
                </>
              ) : (
                <div>
                  <div className={`cs-alert-box ${scoreResult.score >= module.assessment.passScore ? 'success' : 'error'}`} style={{ marginBottom: 10, flexDirection: 'column', gap: 3 }}>
                    <div className="mono" style={{ fontSize: 16, fontWeight: 700 }}>最终得分：{scoreResult.score} / 100</div>
                    <div>{scoreResult.score >= module.assessment.passScore ? '考核通过' : '未达及格线'}（及格分 {module.assessment.passScore}）</div>
                  </div>

                  <table className="cs-table" style={{ border: '1px solid var(--cs-border)', marginBottom: 10 }}>
                    <thead>
                      <tr>
                        <th>评分项</th>
                        <th style={{ width: 52, textAlign: 'right' }}>满分</th>
                        <th style={{ width: 52, textAlign: 'right' }}>得分</th>
                      </tr>
                    </thead>
                    <tbody>
                      {module.assessment.items.map((it) => {
                        const got = scoreResult.earnedIds.has(it.id) ? it.score : 0;
                        return (
                          <tr key={it.id} style={{ cursor: 'default' }}>
                            <td>
                              <div style={{ fontWeight: 500 }}>{it.name}</div>
                              {got === 0 && <div style={{ fontSize: 10.5, color: 'var(--cs-fault)' }}>{it.wrongFeedback}</div>}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>{it.score}</td>
                            <td className="mono" style={{ textAlign: 'right', fontWeight: 700, color: got > 0 ? '#0e7251' : 'var(--cs-fault)' }}>{got}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div style={{ fontWeight: 600, marginBottom: 4 }}>操作证据（{evidenceLog.length}）</div>
                  <div className="cs-info-box" style={{ maxHeight: 140, overflowY: 'auto', fontSize: 11 }}>
                    {evidenceLog.length === 0 ? '无操作记录（空卷 0 分）。' : evidenceLog.map((ev, i) => (
                      <div key={i} style={{ padding: '2px 0', borderBottom: '1px solid #edf2f7' }}>
                        <span className="mono" style={{ color: 'var(--cs-text-muted)' }}>{ev.time}</span> · {ev.detail}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
