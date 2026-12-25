import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Columns2,
  Cpu,
  FolderUp,
  GraduationCap,
  Layers,
  Package,
  Play,
  ShieldAlert,
  Sliders,
  Zap,
} from 'lucide-react';
import type { ProjectData, TrainingMode, ViewMode } from '../types/studio';

interface PortalHomeProps {
  project: ProjectData;
  defaultOpenPortal: boolean;
  onToggleDefaultPortal: (val: boolean) => void;
  onEnterWorkbenchClean: (viewMode?: ViewMode) => void;
  onLaunchFaultTrial: (faultId: string) => void;
  onConvertFaultToModule: (faultId: string) => void;
  onOpenModulePreview: (modId: string, mode: TrainingMode) => void;
  onOpenImport: () => void;
  onOpenExportPack: () => void;
}

type PortalSection = 'start' | 'library' | 'package';

export function PortalHome(props: PortalHomeProps) {
  const [section, setSection] = useState<PortalSection>('start');
  const faultPointCount = props.project.components.filter((c) => c.allowedFaults.length > 0).length;

  return (
    <div className="cs-portal-host">
      <aside className="cs-portal-rail" aria-label="门户任务导航">
        <div>
          <div className="cs-portal-nav-title">工作流入口</div>
          <button
            type="button"
            className={`cs-portal-nav-btn ${section === 'start' ? 'active' : ''}`}
            onClick={() => setSection('start')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Zap size={14} />
              <span>快速开始</span>
            </span>
            <span className="cs-badge muted" style={{ fontSize: 10 }}>推荐</span>
          </button>

          <button
            type="button"
            className={`cs-portal-nav-btn ${section === 'library' ? 'active' : ''}`}
            onClick={() => setSection('library')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Layers size={14} />
              <span>故障与培训库</span>
            </span>
            <span className="cs-badge muted mono" style={{ fontSize: 10 }}>
              {props.project.faults.length + props.project.trainingModules.length}
            </span>
          </button>

          <button
            type="button"
            className={`cs-portal-nav-btn ${section === 'package' ? 'active' : ''}`}
            onClick={() => setSection('package')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Package size={14} />
              <span>配置包交接</span>
            </span>
          </button>

          <div style={{ margin: '14px 6px 0', padding: '10px', background: 'var(--cs-panel-subtle)', border: '1px solid var(--cs-border)', borderRadius: 4, fontSize: 11, color: 'var(--cs-text-muted)', lineHeight: 1.6 }}>
            <div style={{ fontWeight: 600, color: 'var(--cs-text)', marginBottom: 4 }}>远动箱变配置闭环</div>
            <div>1. 选 10kV/0.4kV/ATS/RTU 根因</div>
            <div>2. 试运行验证备自投及遥信传播</div>
            <div>3. 编排验电/万用表学练考步骤</div>
            <div>4. 四项自检导出 ModulePack ZIP</div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--cs-border)', paddingTop: 10, fontSize: 11.5, color: 'var(--cs-text-muted)' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={props.defaultOpenPortal}
              onChange={(e) => props.onToggleDefaultPortal(e.target.checked)}
            />
            <span>启动时先显示门户首页</span>
          </label>
        </div>
      </aside>

      <main className="cs-portal-main">
        <div className="cs-portal-container">
          <div className="cs-portal-header">
            <div>
              <div style={{ fontSize: 11, color: 'var(--cs-text-muted)', fontWeight: 600, letterSpacing: '0.03em' }}>
                TFRAMEWORK STUDIO · 铁路电力远动箱变可视化配置平台
              </div>
              <h1 style={{ margin: '3px 0 0', fontSize: 18, fontWeight: 700, color: 'var(--cs-text)' }}>
                选择本次配置任务起点
              </h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" className="cs-btn" onClick={props.onOpenImport}>
                <FolderUp size={13} />
                <span>导入配置包 (.zip / .json)</span>
              </button>
              <button type="button" className="cs-btn primary" onClick={() => props.onEnterWorkbenchClean('schematic')}>
                <span>进入配置工作台</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>

          {/* Primary Card: Railway 10kV Telecontrol Box Substation Rig */}
          {(section === 'start' || section === 'library') && (
            <section className="cs-portal-card">
              <div className="cs-portal-card-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Cpu size={14} style={{ color: 'var(--cs-primary)' }} />
                  <span>标准站体模板 · {props.project.projectName}</span>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="cs-badge info mono">{props.project.rigId}@{props.project.rigRevision}</span>
                  <span className="cs-badge normal">三舱一体 · 只读标准拓扑</span>
                </div>
              </div>

              <div className="cs-portal-rig-hero">
                <div>
                  <p style={{ margin: '0 0 10px', color: 'var(--cs-text-muted)', fontSize: 12.5, lineHeight: 1.6 }}>
                    {props.project.description}
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    <span className="cs-badge muted">右舱：10kV三工位环网室 (101/102/103)</span>
                    <span className="cs-badge muted">中舱：10/0.4kV变压器室</span>
                    <span className="cs-badge muted">左舱：0.4kV低压/ATS双电源/RTU</span>
                    <span className="cs-badge muted">{props.project.components.length} 组件 · {faultPointCount} 开放故障点</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="cs-btn primary"
                      onClick={() => props.onEnterWorkbenchClean('schematic')}
                    >
                      <Zap size={13} />
                      <span>进入干净画布配置新故障</span>
                    </button>
                    <button
                      type="button"
                      className="cs-btn"
                      onClick={() => props.onEnterWorkbenchClean('linked')}
                    >
                      <Columns2 size={13} />
                      <span>双视图联动浏览箱变柜体 (2D + 3D)</span>
                    </button>
                  </div>
                </div>

                {/* Miniature Single-Line Diagram of Railway 10kV Telecontrol Box Substation */}
                <div
                  style={{
                    background: 'var(--cs-sheet)',
                    border: '1px solid var(--cs-border)',
                    borderRadius: 5,
                    padding: '10px 12px',
                  }}
                >
                  <svg width="100%" height="136" viewBox="0 0 380 136" aria-label="铁路电力远动箱变一次系统微缩示意">
                    {/* 10kV RMU */}
                    <line x1="82" y1="18" x2="82" y2="44" stroke="#0F766E" strokeWidth="2" />
                    <rect x="20" y="42" width="132" height="7" rx="2" fill="#E7F6F0" stroke="#0F766E" strokeWidth="1.4" />
                    <line x1="46" y1="49" x2="46" y2="86" stroke="#0F766E" strokeWidth="1.8" />
                    <line x1="118" y1="49" x2="118" y2="96" stroke="#0F766E" strokeWidth="1.8" />
                    <rect x="38" y="4" width="88" height="18" rx="3" fill="#FFFFFF" stroke="#0F766E" strokeWidth="1.2" />
                    <text x="82" y="16" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#203247">10kV贯通 · 101</text>
                    <text x="86" y="38" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#0F766E">10kV环网母线</text>
                    <rect x="14" y="84" width="64" height="18" rx="3" fill="#F8FAFC" stroke="#94A3B8" />
                    <text x="46" y="96" textAnchor="middle" fontSize="8.5" fill="#0E7251">102环网出线</text>

                    {/* 103 + T1 Transformer */}
                    <rect x="84" y="92" width="68" height="34" rx="3" fill="#FFFBEB" stroke="#D97706" strokeWidth="1.2" />
                    <text x="118" y="106" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#203247">103 · FU103</text>
                    <text x="118" y="120" textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="#92400E">T1 10/0.4kV</text>

                    {/* Riser to ATS */}
                    <path d="M 152 109 L 176 109 L 176 26 L 214 26 L 214 48" fill="none" stroke="#15966B" strokeWidth="1.8" />
                    <line x1="274" y1="26" x2="274" y2="48" stroke="#15966B" strokeWidth="1.8" />
                    <rect x="246" y="8" width="58" height="18" rx="3" fill="#FFFFFF" stroke="#15966B" strokeWidth="1.2" />
                    <text x="275" y="20" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#0E7251">Ⅱ路备用400V</text>

                    {/* ATS -> LV_BUS */}
                    <rect x="200" y="48" width="88" height="22" rx="3" fill="#E7F6F0" stroke="#15966B" strokeWidth="1.4" />
                    <text x="244" y="62" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0E7251">ATS 双电源自投</text>
                    <line x1="244" y1="70" x2="244" y2="86" stroke="#15966B" strokeWidth="1.8" />
                    <rect x="192" y="86" width="104" height="6" rx="2" fill="#E7F6F0" stroke="#15966B" strokeWidth="1.3" />
                    <line x1="216" y1="92" x2="216" y2="108" stroke="#15966B" strokeWidth="1.6" />
                    <line x1="272" y1="92" x2="272" y2="108" stroke="#15966B" strokeWidth="1.6" />
                    <rect x="186" y="108" width="58" height="18" rx="3" fill="#FFFFFF" stroke="#15966B" />
                    <text x="215" y="120" textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="#0E7251">信号400V</text>
                    <rect x="248" y="108" width="54" height="18" rx="3" fill="#FFFFFF" stroke="#94A3B8" />
                    <text x="275" y="120" textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="#203247">综合400V</text>

                    {/* RTU */}
                    <path d="M 296 89 L 318 89" stroke="#207AF5" strokeWidth="1.3" strokeDasharray="3 2" />
                    <rect x="318" y="68" width="54" height="42" rx="3" fill="#EEF5FD" stroke="#1769D2" strokeWidth="1.3" />
                    <text x="345" y="85" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#153455">远动RTU</text>
                    <text x="345" y="101" textAnchor="middle" fontSize="8.5" fontFamily="monospace" fill="#0E7251">READY=1</text>
                  </svg>
                </div>
              </div>
            </section>
          )}

          {/* Two-Column Quick Jump */}
          {(section === 'start' || section === 'library') && (
            <div className="cs-portal-grid-2">
              <section className="cs-portal-card">
                <div className="cs-portal-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ShieldAlert size={14} style={{ color: 'var(--cs-fault)' }} />
                    <span>典型远动箱变故障场景（点击直达验证）</span>
                  </span>
                  <span className="cs-badge muted mono">{props.project.faults.length} 个</span>
                </div>
                <div>
                  {props.project.faults.map((f) => (
                    <div key={f.id} className="cs-portal-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="mono" style={{ fontWeight: 700, color: 'var(--cs-fault)' }}>{f.id}</span>
                          <span style={{ fontWeight: 600 }}>{f.name}</span>
                          <span className="cs-badge muted" style={{ fontSize: 10 }}>{f.difficulty}</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--cs-text-muted)', marginTop: 2 }}>
                          根因：<span className="mono">{f.overrides.map((o) => `${o.targetId}=${o.value}`).join(', ')}</span> · {f.category}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                        <button type="button" className="cs-btn sm" onClick={() => props.onLaunchFaultTrial(f.id)}>
                          <Play size={11} />
                          <span>试运行</span>
                        </button>
                        <button type="button" className="cs-btn sm" onClick={() => props.onConvertFaultToModule(f.id)}>
                          <GraduationCap size={11} />
                          <span>转模块</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="cs-portal-card">
                <div className="cs-portal-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <GraduationCap size={14} style={{ color: 'var(--cs-primary)' }} />
                    <span>巡检与测量培训模块（一键学员端预览）</span>
                  </span>
                  <span className="cs-badge muted mono">{props.project.trainingModules.length} 个</span>
                </div>
                <div>
                  {props.project.trainingModules.map((mod) => (
                    <div key={mod.id} className="cs-portal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                          <div style={{ fontWeight: 600 }}>
                            {mod.name} <span className="mono" style={{ fontSize: 11, color: 'var(--cs-text-muted)' }}>v{mod.version}</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--cs-text-muted)', marginTop: 2 }}>
                            关联故障：<span className="mono">{mod.sourceFaultIds.join(', ') || '基础演示'}</span> · {mod.practiceSteps.length} 步巡检 · 考核 {mod.assessment.totalScore} 分
                          </div>
                        </div>
                        {mod.validationPassed && <span className="cs-badge normal">四项自检通过</span>}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button type="button" className="cs-btn sm" disabled={!mod.modes.includes('learning')} onClick={() => props.onOpenModulePreview(mod.id, 'learning')}>
                          <BookOpen size={11} />
                          <span>学习预览</span>
                        </button>
                        <button type="button" className="cs-btn sm" disabled={!mod.modes.includes('practice')} onClick={() => props.onOpenModulePreview(mod.id, 'practice')}>
                          <Sliders size={11} />
                          <span>练习预览</span>
                        </button>
                        <button type="button" className="cs-btn sm" disabled={!mod.modes.includes('assessment')} onClick={() => props.onOpenModulePreview(mod.id, 'assessment')}>
                          <ClipboardCheck size={11} />
                          <span>考核预览</span>
                        </button>
                        <button type="button" className="cs-btn sm primary" style={{ marginLeft: 'auto' }} onClick={props.onOpenExportPack}>
                          <Package size={11} />
                          <span>导出配置包</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {(section === 'start' || section === 'package') && (
            <section className="cs-portal-card">
              <div className="cs-portal-card-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Activity size={14} style={{ color: 'var(--cs-normal)' }} />
                  <span>标准配置包交接契约（ModulePack ZIP）</span>
                </span>
                <span style={{ fontSize: 11, color: 'var(--cs-text-muted)' }}>
                  对外导出纯数据配置包 → 我方 TFramework Builder 自动构建实包与签收报告
                </span>
              </div>
              <div style={{ padding: '12px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--cs-text-muted)' }}>
                  支持导入此前导出的 <span className="mono">.zip (ModulePack)</span> 或 <span className="mono">.studio.json</span> 继续编辑，自动核验 SHA-256 文件摘要与站体版本兼容性。
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="cs-btn sm" onClick={props.onOpenImport}>
                    <FolderUp size={12} />
                    <span>选择文件导入</span>
                  </button>
                  <button type="button" className="cs-btn sm primary" onClick={props.onOpenExportPack}>
                    <Package size={12} />
                    <span>检查并导出配置包</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
