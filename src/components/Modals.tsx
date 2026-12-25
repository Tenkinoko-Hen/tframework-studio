import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Columns2,
  Download,
  FileJson,
  HelpCircle,
  Package,
  ShieldAlert,
  X,
} from 'lucide-react';
import { downloadModulePackZip, downloadProjectConfigJSON } from '../engine/modulePack';
import { solveProject } from '../engine/solver';
import { runFourExportChecks } from '../engine/validator';
import type {
  FaultOverride,
  FaultScenario,
  ProjectData,
  SimulationResult,
  TrainingModule,
} from '../types/studio';

/* ================= Save Fault Configuration Modal ================= */
interface SaveFaultModalProps {
  draftOverrides: FaultOverride[];
  sim: SimulationResult;
  suggestedId: string;
  onClose: () => void;
  onSave: (fault: FaultScenario, openWizardAfter: boolean) => void;
}

export function SaveFaultModal({ draftOverrides, sim, suggestedId, onClose, onSave }: SaveFaultModalProps) {
  const [name, setName] = useState(
    draftOverrides.length > 1
      ? `${draftOverrides.map((o) => o.targetId).join('与')}组合异常`
      : draftOverrides.length === 1
      ? `${draftOverrides[0].targetId} 故障场景`
      : '新建远动箱变故障'
  );
  const [category, setCategory] = useState(draftOverrides.length > 1 ? '组合综合故障' : '保护器件故障');
  const [difficulty, setDifficulty] = useState<'简单' | '中等' | '困难'>(draftOverrides.length > 1 ? '困难' : '中等');
  const [description, setDescription] = useState(
    draftOverrides.length > 0
      ? `正式故障根因：${draftOverrides.map((o) => `${o.targetId}=${o.value}`).join('，')}。预计影响 ${sim.affectedIds.size} 个关联节点。`
      : '请先在右侧属性栏选中设备并配置允许的故障根因。'
  );

  const expectedSnapshot = useMemo(() => {
    const out: Record<string, number> = {};
    for (const key of ['HV_OUT', 'TP_HV', 'M_TR', 'TP_LV1', 'LV_BUS', 'M_SIG', 'M_AUX', 'READY']) {
      if (sim.values[key] !== undefined) out[key] = sim.values[key];
    }
    return out;
  }, [sim.values]);

  const buildFault = (): FaultScenario => ({
    id: suggestedId,
    name: name.trim() || suggestedId,
    category,
    difficulty,
    description,
    overrides: draftOverrides.map((o) => ({ ...o })),
    expected: expectedSnapshot,
    enabled: true,
    verified: draftOverrides.length > 0,
    isBuiltIn: false,
    createdAt: new Date().toLocaleString('zh-CN'),
  });

  return (
    <div className="cs-modal-backdrop">
      <div className="cs-modal" style={{ width: 560 }}>
        <div className="cs-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <ShieldAlert size={16} />
            <span>保存故障配置 ({suggestedId})</span>
          </div>
          <button type="button" className="cs-icon-btn" style={{ color: '#fff' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="cs-modal-body">
          <div className="cs-alert-box info" style={{ marginBottom: 12 }}>
            <div>
              保存内容仅取自<strong>故障配置态</strong>，不会将试运行期间的临时开关/柜门/验电操作写入故障初始定义。
            </div>
          </div>

          {draftOverrides.length === 0 && (
            <div className="cs-alert-box warn" style={{ marginBottom: 12 }}>
              <div>当前配置态无故障根因覆写。请先在右侧选择允许故障的组件（如 FU103、QF_SIG、ATS）并设置异常。</div>
            </div>
          )}

          <div className="cs-kv-grid" style={{ gap: '10px 12px' }}>
            <label className="cs-kv-label">故障名称</label>
            <input className="cs-input" value={name} onChange={(e) => setName(e.target.value)} />

            <label className="cs-kv-label">所属分类</label>
            <select className="cs-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option>保护器件故障</option>
              <option>开关机构故障</option>
              <option>ATS切换故障</option>
              <option>变压器故障</option>
              <option>远动控制故障</option>
              <option>贯通进线故障</option>
              <option>备用电源故障</option>
              <option>组合综合故障</option>
            </select>

            <label className="cs-kv-label">难度</label>
            <select className="cs-select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as '简单' | '中等' | '困难')}>
              <option value="简单">简单</option>
              <option value="中等">中等</option>
              <option value="困难">困难</option>
            </select>

            <label className="cs-kv-label">故障描述</label>
            <textarea className="cs-textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="cs-info-box" style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11.5, marginBottom: 4 }}>
              <span style={{ color: 'var(--cs-text-muted)' }}>正式根因（overrides）：</span>
              <strong className="mono" style={{ color: 'var(--cs-fault)' }}>
                {draftOverrides.length > 0 ? draftOverrides.map((o) => `${o.targetId}=${o.value}`).join(', ') : '无'}
              </strong>
            </div>
            <div style={{ fontSize: 11.5 }}>
              <span style={{ color: 'var(--cs-text-muted)' }}>预期校验基线（expected，不参与求解）：</span>
              <span className="mono">
                {Object.entries(expectedSnapshot).map(([k, v]) => `${k}=${v}`).join(' · ')}
              </span>
            </div>
          </div>
        </div>

        <div className="cs-modal-footer">
          <button type="button" className="cs-btn" onClick={onClose}>取消</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cs-btn" disabled={draftOverrides.length === 0} onClick={() => onSave(buildFault(), false)}>
              保存故障
            </button>
            <button type="button" className="cs-btn primary" disabled={draftOverrides.length === 0} onClick={() => onSave(buildFault(), true)}>
              保存并转为培训模块
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= Fault Comparison Modal (10kV RMU & 0.4kV ATS Diagnostic Comparison) ================= */
interface CompareModalProps {
  project: ProjectData;
  onClose: () => void;
  onLoadFaultOverrides: (label: string, overrides: FaultOverride[]) => void;
}

export function FaultCompareModal({ project, onClose, onLoadFaultOverrides }: CompareModalProps) {
  const presets = useMemo(() => [
    { id: 'CASE_FU103', label: '高压对比A：FU103=0（103限流熔断器熔断）', overrides: [{ targetId: 'FU103', value: 0 as const, faultCode: 'force0' as const }] },
    { id: 'CASE_QF103', label: '高压对比B：QF103=0（103主变负荷开关跳闸）', overrides: [{ targetId: 'QF103', value: 0 as const, faultCode: 'force0' as const }] },
    { id: 'CASE_QFSIG', label: '低压对比C：QF_SIG=0（信号主馈线跳闸）', overrides: [{ targetId: 'QF_SIG', value: 0 as const, faultCode: 'force0' as const }] },
    { id: 'CASE_ATS', label: '低压对比D：ATS=0（ATS切换机构拒动）', overrides: [{ targetId: 'ATS', value: 0 as const, faultCode: 'force0' as const }] },
    { id: 'NORMAL', label: '正常运行基线', overrides: [] as FaultOverride[] },
    ...project.faults.map((f) => ({ id: f.id, label: `${f.id}：${f.name}`, overrides: f.overrides })),
  ], [project.faults]);

  const [leftId, setLeftId] = useState('CASE_FU103');
  const [rightId, setRightId] = useState('CASE_QF103');
  const leftPreset = presets.find((p) => p.id === leftId) ?? presets[0];
  const rightPreset = presets.find((p) => p.id === rightId) ?? presets[1];

  const simLeft = useMemo(() => solveProject(project, leftPreset.overrides), [project, leftPreset]);
  const simRight = useMemo(() => solveProject(project, rightPreset.overrides), [project, rightPreset]);

  const keys = ['HV_BUS', 'HV_OUT', 'QF103', 'TP_HV', 'FU103', 'T1', 'M_TR', 'TP_LV1', 'ATS', 'LV_BUS', 'TP_SIG', 'M_SIG', 'M_AUX', 'RTU', 'READY'];

  return (
    <div className="cs-modal-backdrop">
      <div className="cs-modal" style={{ width: 800 }}>
        <div className="cs-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Columns2 size={16} />
            <span>远动箱变同现象不同根因 · 测点对比分析</span>
          </div>
          <button type="button" className="cs-icon-btn" style={{ color: '#fff' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="cs-modal-body">
          <div className="cs-alert-box info" style={{ marginBottom: 12 }}>
            <div>
              <strong>核心巡检教学价值：</strong>同样导致主变失压 <span className="mono">M_TR=0V</span> 并触发 ATS 切至备用电源，当根因为 <span className="mono">FU103=0</span> 时 103 柜高压验电点 <span className="mono">TP_HV=10kV（带电）</span>；当根因为 <span className="mono">QF103=0</span> 时 <span className="mono">TP_HV=0kV（无电）</span>。
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <select className="cs-select" value={leftId} onChange={(e) => setLeftId(e.target.value)}>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <select className="cs-select" value={rightId} onChange={(e) => setRightId(e.target.value)}>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>

          <div style={{ border: '1px solid var(--cs-border)', borderRadius: 4, overflow: 'hidden' }}>
            <table className="cs-table">
              <thead>
                <tr>
                  <th style={{ width: 92 }}>编号</th>
                  <th>设备名称</th>
                  <th style={{ width: 120, textAlign: 'right' }}>场景 A</th>
                  <th style={{ width: 120, textAlign: 'right' }}>场景 B</th>
                  <th>巡检区分结论</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((id) => {
                  const comp = project.components.find((c) => c.id === id);
                  if (!comp) return null;
                  const va = simLeft.values[id] ?? 0;
                  const vb = simRight.values[id] ?? 0;
                  const diff = va !== vb;
                  return (
                    <tr key={id} style={{ background: diff ? '#fef5e6' : undefined }}>
                      <td className="mono" style={{ fontWeight: 700 }}>{id}</td>
                      <td>{comp.name}</td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 600, color: simLeft.rootFaultIds.has(id) ? 'var(--cs-fault)' : va > 0 ? '#0e7251' : '#64748b' }}>
                        {va}{comp.unit ?? ''} {simLeft.rootFaultIds.has(id) ? '(根因)' : ''}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 600, color: simRight.rootFaultIds.has(id) ? 'var(--cs-fault)' : vb > 0 ? '#0e7251' : '#64748b' }}>
                        {vb}{comp.unit ?? ''} {simRight.rootFaultIds.has(id) ? '(根因)' : ''}
                      </td>
                      <td>{diff ? <span className="cs-badge affected">关键区分测点</span> : <span style={{ color: 'var(--cs-text-subtle)', fontSize: 11 }}>表现一致</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cs-modal-footer">
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="cs-btn sm" onClick={() => { onLoadFaultOverrides(leftPreset.label, leftPreset.overrides); onClose(); }}>
              载入场景 A 配置
            </button>
            <button type="button" className="cs-btn sm" onClick={() => { onLoadFaultOverrides(rightPreset.label, rightPreset.overrides); onClose(); }}>
              载入场景 B 配置
            </button>
          </div>
          <button type="button" className="cs-btn primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}

/* ================= Export ModulePack ZIP Modal ================= */
interface ExportPackModalProps {
  project: ProjectData;
  onClose: () => void;
  onExported: (filename: string, fileCount: number) => void;
}

export function ExportPackModal({ project, onClose, onExported }: ExportPackModalProps) {
  const [selectedModId, setSelectedModId] = useState(project.trainingModules.at(-1)?.id ?? '');
  const [exporting, setExporting] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastDone, setLastDone] = useState<string | null>(null);

  const mod: TrainingModule | undefined = project.trainingModules.find((m) => m.id === selectedModId) ?? project.trainingModules[0];
  const fault = mod?.sourceFaultIds[0]
    ? project.faults.find((f) => f.id === mod.sourceFaultIds[0])
    : project.faults[0];

  const checks = useMemo(() => runFourExportChecks(project, mod, fault), [project, mod, fault]);
  const allPassed = checks.every((c) => c.status === 'pass');

  const totalScore = mod ? mod.assessment.items.reduce((s, x) => s + Number(x.score || 0), 0) : 0;

  const handleDownloadZip = async () => {
    if (!mod || !allPassed) return;
    setExporting(true);
    setLastError(null);
    try {
      const res = await downloadModulePackZip(project, mod, fault);
      setLastDone(`已导出 ${res.filename}（含 ${res.fileCount} 个标准文件及 SHA-256 校验摘要）。`);
      onExported(res.filename, res.fileCount);
    } catch (e) {
      setLastError(e instanceof Error ? e.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="cs-modal-backdrop">
      <div className="cs-modal" style={{ width: 680 }}>
        <div className="cs-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Package size={16} />
            <span>导出标准培训模块配置包（ModulePack ZIP）</span>
          </div>
          <button type="button" className="cs-icon-btn" style={{ color: '#fff' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="cs-modal-body">
          <div className="cs-alert-box warn" style={{ marginBottom: 12 }}>
            <div>
              说明：本配置包交付给研发团队与 <strong>TFramework Builder</strong> 自动化构建工具使用，当前网页<strong>不会也不假装直接编译 EXE / APK</strong>。导出内容已剔除全部临时试运行状态。
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>选择要导出的培训模块</label>
            <select className="cs-select" value={selectedModId} onChange={(e) => setSelectedModId(e.target.value)}>
              {project.trainingModules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (v{m.version} · {m.id})
                </option>
              ))}
            </select>
          </div>

          <div className="cs-info-box" style={{ marginBottom: 12 }}>
            <div className="cs-kv-grid" style={{ gridTemplateColumns: '126px 1fr 126px 1fr', gap: '6px 10px' }}>
              <span className="cs-kv-label">工程名称</span>
              <span className="cs-kv-val">{project.projectName}</span>
              <span className="cs-kv-label">模块名称</span>
              <span className="cs-kv-val">{mod?.name ?? '未选定'}</span>
              <span className="cs-kv-label">模块版本</span>
              <span className="cs-kv-val mono">v{mod?.version ?? '-'}</span>
              <span className="cs-kv-label">标准模板版本</span>
              <span className="cs-kv-val mono">{project.rigId}@{project.rigRevision}</span>
              <span className="cs-kv-label">包含故障数量</span>
              <span className="cs-kv-val mono">{project.faults.length}</span>
              <span className="cs-kv-label">学习内容数量</span>
              <span className="cs-kv-val mono">{mod?.learning.knowledgePoints.length ?? 0} 条知识点</span>
              <span className="cs-kv-label">练习步骤数量</span>
              <span className="cs-kv-val mono">{mod?.practiceSteps.length ?? 0} 步</span>
              <span className="cs-kv-label">考核总分</span>
              <span className="cs-kv-val mono" style={{ color: totalScore === 100 ? '#0e7251' : 'var(--cs-fault)' }}>
                {totalScore} / 100
              </span>
              <span className="cs-kv-label">依赖资源</span>
              <span className="cs-kv-val mono" style={{ fontSize: 10.5, gridColumn: 'span 3' }}>
                {project.sharedDependencies.join(' · ')}
              </span>
            </div>
          </div>

          <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6 }}>导出前四项自动检查（干净会话独立验证）</div>
          {checks.map((chk) => (
            <div
              key={chk.id}
              className={`cs-alert-box ${chk.status === 'pass' ? 'success' : chk.status === 'fail' ? 'error' : 'warn'}`}
              style={{ marginBottom: 5, fontSize: 11.5 }}
            >
              {chk.status === 'pass' ? (
                <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              ) : chk.status === 'fail' ? (
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              ) : (
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              )}
              <div>
                <strong>{chk.title}</strong> · {chk.summary}
                {chk.status !== 'pass' && (
                  <div style={{ marginTop: 2, opacity: 0.9 }}>{chk.details.join('；')}</div>
                )}
              </div>
            </div>
          ))}

          {lastError && <div className="cs-alert-box error" style={{ marginTop: 8 }}><div>{lastError}</div></div>}
          {lastDone && <div className="cs-alert-box success" style={{ marginTop: 8 }}><div>{lastDone}</div></div>}
        </div>

        <div className="cs-modal-footer">
          <button type="button" className="cs-btn" onClick={() => downloadProjectConfigJSON(project)}>
            <FileJson size={13} />
            <span>仅导出工程 JSON</span>
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cs-btn" onClick={onClose}>关闭</button>
            <button type="button" className="cs-btn primary" disabled={!allPassed || !mod || exporting} onClick={handleDownloadZip}>
              <Download size={13} />
              <span>{exporting ? '正在打包...' : allPassed ? '导出 ModulePack ZIP' : '检查未通过，禁止正式导出'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= Help Modal ================= */
export function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="cs-modal-backdrop">
      <div className="cs-modal" style={{ width: 580 }}>
        <div className="cs-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <HelpCircle size={16} />
            <span>TFramework Studio V2.1 · 铁路电力远动箱变配置说明</span>
          </div>
          <button type="button" className="cs-icon-btn" style={{ color: '#fff' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="cs-modal-body" style={{ fontSize: 12.5 }}>
          <div className="cs-info-box" style={{ marginBottom: 10 }}>
            <strong>箱变三舱结构与巡检工具规程：</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>
              <li><strong>右舱（10kV高压室）</strong>：101贯通进线柜、102环网出线柜、103主变保护柜（负荷开关+限流熔断器），须佩戴<strong>绝缘手套</strong>并用<strong>10kV验电器</strong>验电。</li>
              <li><strong>中舱（变压器室）</strong>：10/0.4kV 配电变压器 T1 与温控遥测表 M_TR。</li>
              <li><strong>左舱（0.4kV低压/ATS/RTU室）</strong>：ATS 双电源自动投切（Ⅰ路失压自投Ⅱ路保信号不断电）、低压馈线及远动 RTU，使用<strong>低压万用表</strong>测量。</li>
            </ul>
          </div>
          <div className="cs-info-box">
            <strong>配置态与试运行态分离：</strong>
            <div style={{ marginTop: 4, lineHeight: 1.65 }}>
              试运行期间开柜门、拨开关、验电与万用表测量仅作用于隔离沙盒，不会污染正式故障定义。点击“保存故障”始终只保存正式配置态。
            </div>
          </div>
        </div>
        <div className="cs-modal-footer">
          <span style={{ fontSize: 11, color: 'var(--cs-text-muted)' }}>教学演示布尔求解核 · 非真实电网电磁暂态计算</span>
          <button type="button" className="cs-btn primary" onClick={onClose}>知道了</button>
        </div>
      </div>
    </div>
  );
}
