import { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Gauge,
  GitBranch,
  Info,
  Maximize2,
  Minimize2,
  PanelBottomClose,
} from 'lucide-react';
import { getGateExpression } from '../engine/solver';
import type {
  BottomTab,
  ComponentNode,
  FourCheckResult,
  ImpactClass,
  LogicRule,
  OperationLog,
  SimulationResult,
} from '../types/studio';

interface BottomPanelProps {
  height: number;
  maximized: boolean;
  activeTab: BottomTab;
  components: ComponentNode[];
  rules: LogicRule[];
  logs: OperationLog[];
  sim: SimulationResult;
  fourChecks: FourCheckResult[];
  activeStepLimit: number | null;
  onChangeTab: (tab: BottomTab) => void;
  onToggleMaximize: () => void;
  onCollapse: () => void;
  onSelectComponent: (id: string) => void;
  onSelectStep: (step: number | null) => void;
  onRunChecksNow: () => void;
}

type ChangeFilter = 'all' | 'changed' | ImpactClass;

export function BottomPanel(props: BottomPanelProps) {
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>('changed');

  const checkFailCount =
    props.sim.issues.filter((i) => i.level === 'error').length +
    props.fourChecks.filter((c) => c.status === 'fail').length;

  const tabs: { id: BottomTab; label: string; badge?: number; icon: React.ReactNode }[] = [
    { id: 'changes', label: '状态变化', badge: props.sim.diffs.length, icon: <Activity size={12} /> },
    { id: 'propagation', label: '传播路径', badge: props.sim.waves.length, icon: <GitBranch size={12} /> },
    { id: 'metrics', label: '电气量', icon: <Gauge size={12} /> },
    { id: 'logic', label: '逻辑计算', icon: <Cpu size={12} /> },
    { id: 'logs', label: '操作记录', badge: props.logs.length, icon: <ClipboardList size={12} /> },
    { id: 'checks', label: '配置检查', badge: checkFailCount, icon: <CheckCircle2 size={12} /> },
  ];

  const filteredEntries = useMemo(() => {
    if (changeFilter === 'all') return props.sim.entries;
    if (changeFilter === 'changed') return props.sim.diffs;
    return props.sim.entries.filter((e) => e.impactClass === changeFilter);
  }, [props.sim.entries, props.sim.diffs, changeFilter]);

  const metricNodes = props.components.filter(
    (c) => c.category === 'meter' || c.category === 'testpoint' || c.category === 'lamp' || c.category === 'status'
  );

  const classLabel = (c: ImpactClass) => {
    if (c === 'root') return { text: '根因', cls: 'fault' };
    if (c === 'direct') return { text: '直接影响', cls: 'affected' };
    if (c === 'indirect') return { text: '间接影响', cls: 'affected' };
    return { text: '未受影响', cls: 'normal' };
  };

  return (
    <section className="cs-bottom" style={{ height: props.maximized ? '56vh' : props.height }}>
      <div className="cs-bottom-header">
        <div className="cs-bottom-tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`cs-bottom-tab ${props.activeTab === t.id ? 'active' : ''}`}
              onClick={() => props.onChangeTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span
                  className={`cs-badge ${
                    t.id === 'checks' && checkFailCount > 0 ? 'fault' : t.id === 'changes' ? 'affected' : 'muted'
                  }`}
                  style={{ fontSize: 10, padding: '0 4px', marginLeft: 2 }}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, borderLeft: '1px solid var(--cs-border)', paddingLeft: 4 }}>
          <button type="button" className="cs-icon-btn" title={props.maximized ? '还原高度' : '放大分析面板'} onClick={props.onToggleMaximize}>
            {props.maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
          <button type="button" className="cs-icon-btn" title="折叠底部面板" onClick={props.onCollapse}>
            <PanelBottomClose size={12} />
          </button>
        </div>
      </div>

      <div className="cs-scroll">
        {/* 状态变化 (exact V2.0 §4.4 filters & impact classifications) */}
        {props.activeTab === 'changes' && (
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 4,
                padding: '5px 10px',
                background: '#f6f9fc',
                borderBottom: '1px solid var(--cs-border)',
              }}
            >
              {(
                [
                  ['all', `全部组件 (${props.sim.entries.length})`],
                  ['changed', `仅变化组件 (${props.sim.diffs.length})`],
                  ['root', `仅根因 (${props.sim.rootFaultIds.size})`],
                  ['direct', `直接影响 (${props.sim.directAffectedIds.size})`],
                  ['indirect', `间接影响 (${props.sim.indirectAffectedIds.size})`],
                  ['unaffected', `未受影响 (${props.sim.entries.length - props.sim.diffs.length})`],
                ] as [ChangeFilter, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`cs-filter-chip ${changeFilter === k ? 'active' : ''}`}
                  onClick={() => setChangeFilter(k)}
                >
                  {label}
                </button>
              ))}
              {props.sim.unaffectedZones.length > 0 && (
                <span style={{ marginLeft: 'auto', fontSize: 11, color: '#0e7251' }}>
                  未受影响支路：{props.sim.unaffectedZones.join('、')}
                </span>
              )}
            </div>

            {filteredEntries.length === 0 ? (
              <div style={{ padding: 14, color: 'var(--cs-text-muted)' }}>
                当前筛选条件下无记录。{changeFilter === 'changed' ? '可在右侧选中组件（如 FU1）设置故障并点击「应用并试运行」。' : ''}
              </div>
            ) : (
              <table className="cs-table">
                <thead>
                  <tr>
                    <th style={{ width: 84 }}>组件</th>
                    <th>名称</th>
                    <th style={{ width: 76, textAlign: 'right' }}>正常值</th>
                    <th style={{ width: 76, textAlign: 'right' }}>当前值</th>
                    <th style={{ width: 84 }}>分类</th>
                    <th>原因</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((d) => {
                    const cls = classLabel(d.impactClass);
                    return (
                      <tr key={d.componentId} onClick={() => props.onSelectComponent(d.componentId)}>
                        <td className="mono" style={{ fontWeight: 700 }}>{d.componentId}</td>
                        <td>{d.componentName}</td>
                        <td className="mono" style={{ textAlign: 'right', color: 'var(--cs-text-muted)' }}>
                          {d.oldValue}
                          {d.unit ?? ''}
                        </td>
                        <td
                          className="mono"
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            color: d.impactClass === 'root' ? 'var(--cs-fault)' : d.impactClass === 'unaffected' ? '#0e7251' : '#a36200',
                          }}
                        >
                          {d.newValue}
                          {d.unit ?? ''}
                        </td>
                        <td>
                          <span className={`cs-badge ${cls.cls}`}>{cls.text}</span>
                        </td>
                        <td>{d.reason}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* 传播路径 */}
        {props.activeTab === 'propagation' && (
          <div style={{ padding: 10 }}>
            {props.sim.waves.length === 0 ? (
              <div style={{ color: 'var(--cs-text-muted)' }}>当前无故障传播路径。载入故障或注入异常后可按依赖层级查看。</div>
            ) : (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, fontSize: 11.5 }}>
                  <span style={{ color: 'var(--cs-text-muted)' }}>按依赖层级查看：</span>
                  <button type="button" className={`cs-btn sm ${props.activeStepLimit === null ? 'primary' : ''}`} onClick={() => props.onSelectStep(null)}>
                    显示全部
                  </button>
                  {props.sim.waves.map((w) => (
                    <button key={w.step} type="button" className={`cs-btn sm ${props.activeStepLimit === w.step ? 'primary' : ''}`} onClick={() => props.onSelectStep(w.step)}>
                      第 {w.step + 1} 步 ({w.nodes.length})
                    </button>
                  ))}
                  <span style={{ marginLeft: 'auto', color: 'var(--cs-text-subtle)' }}>层级仅代表依赖顺序，不代表物理时间。</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, overflowX: 'auto', paddingBottom: 6 }}>
                  {props.sim.waves.map((w, idx) => {
                    const dimmed = props.activeStepLimit !== null && w.step > props.activeStepLimit;
                    return (
                      <div key={w.step} style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: dimmed ? 0.35 : 1 }}>
                        <div style={{ minWidth: 168, border: '1px solid var(--cs-border)', borderRadius: 4, background: '#fafbfd', padding: 7 }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--cs-text-muted)', marginBottom: 5 }}>
                            层级 {w.step} · {w.step === 0 ? '根因触发' : w.step === 1 ? '直接影响' : '间接影响'}
                          </div>
                          {w.nodes.map((n) => (
                            <div
                              key={n.id}
                              onClick={() => props.onSelectComponent(n.id)}
                              style={{
                                padding: '4px 6px',
                                marginBottom: 4,
                                borderRadius: 3,
                                background: n.impactClass === 'root' ? '#fdecec' : '#fef5e6',
                                border: `1px solid ${n.impactClass === 'root' ? '#f3b5b5' : '#f5cf8d'}`,
                                cursor: 'pointer',
                                fontSize: 11.5,
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                                <span className="mono">{n.id}</span>
                                <span className="mono">{n.oldValue}→{n.newValue}</span>
                              </div>
                              <div style={{ fontSize: 10.5, color: 'var(--cs-text-muted)' }}>{n.reason}</div>
                            </div>
                          ))}
                        </div>
                        {idx < props.sim.waves.length - 1 && <ArrowRight size={14} style={{ color: '#94a3b8', flexShrink: 0 }} />}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 电气量 */}
        {props.activeTab === 'metrics' && (
          <table className="cs-table">
            <thead>
              <tr>
                <th style={{ width: 90 }}>编号</th>
                <th>测点 / 仪表</th>
                <th style={{ width: 90, textAlign: 'right' }}>正常值</th>
                <th style={{ width: 90, textAlign: 'right' }}>当前值</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {metricNodes.map((m) => {
                const cur = props.sim.values[m.id] ?? 0;
                const base = props.sim.baselineValues[m.id] ?? 0;
                return (
                  <tr key={m.id} onClick={() => props.onSelectComponent(m.id)}>
                    <td className="mono" style={{ fontWeight: 700 }}>{m.id}</td>
                    <td>{m.name}</td>
                    <td className="mono" style={{ textAlign: 'right', color: 'var(--cs-text-muted)' }}>{base}{m.unit ?? ''}</td>
                    <td className="mono" style={{ textAlign: 'right', fontWeight: 700, color: cur !== base ? 'var(--cs-fault)' : cur > 0 ? '#0e7251' : '#64748b' }}>
                      {cur}{m.unit ?? ''}
                    </td>
                    <td>
                      {cur !== base ? <span className="cs-badge affected">较基线变化（演示值）</span> : <span className="cs-badge normal">正常</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* 逻辑计算 */}
        {props.activeTab === 'logic' && (
          <table className="cs-table">
            <thead>
              <tr>
                <th style={{ width: 100 }}>目标节点</th>
                <th style={{ width: 80 }}>门类型</th>
                <th>标准计算表达式（只读）</th>
                <th>当前输入</th>
                <th style={{ width: 70, textAlign: 'right' }}>输出</th>
              </tr>
            </thead>
            <tbody>
              {props.rules.map((r) => (
                <tr key={r.id} onClick={() => props.onSelectComponent(r.targetId)}>
                  <td className="mono" style={{ fontWeight: 700 }}>{r.targetId}</td>
                  <td><span className="cs-badge muted mono">{r.gateType}</span></td>
                  <td className="mono">{getGateExpression(r.gateType, r.inputs)}</td>
                  <td className="mono">{r.inputs.map((i) => `${i}=${props.sim.values[i] ?? 0}`).join('  ')}</td>
                  <td className="mono" style={{ textAlign: 'right', fontWeight: 700, color: (props.sim.values[r.targetId] ?? 0) > 0 ? '#0e7251' : 'var(--cs-fault)' }}>
                    {props.sim.values[r.targetId] ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* 操作记录 */}
        {props.activeTab === 'logs' && (
          <table className="cs-table">
            <thead>
              <tr>
                <th style={{ width: 86 }}>时间</th>
                <th style={{ width: 76 }}>状态层</th>
                <th style={{ width: 112 }}>操作</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              {props.logs.length === 0 ? (
                <tr><td colSpan={4} style={{ color: 'var(--cs-text-muted)' }}>暂无操作记录。</td></tr>
              ) : (
                props.logs.map((l) => (
                  <tr key={l.id} onClick={() => l.targetId && props.onSelectComponent(l.targetId)}>
                    <td className="mono" style={{ color: 'var(--cs-text-muted)' }}>{l.timestamp}</td>
                    <td>
                      <span className={`cs-badge ${l.scope === 'runtime' ? 'affected' : l.scope === 'validation' ? 'info' : 'muted'}`}>
                        {l.scope === 'runtime' ? '试运行' : l.scope === 'validation' ? '校验' : '配置'}
                      </span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{l.action}</td>
                    <td>{l.detail}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 配置检查（四项导出前独立自检 + 失败归属） */}
        {props.activeTab === 'checks' && (
          <div style={{ padding: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: 12 }}>导出前四项独立自检（干净会话验证）</strong>
              <button type="button" className="cs-btn sm" onClick={props.onRunChecksNow}>
                重新执行四项自检
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, marginBottom: 8 }}>
              {props.fourChecks.map((chk) => (
                <div
                  key={chk.id}
                  className={`cs-alert-box ${chk.status === 'pass' ? 'success' : chk.status === 'fail' ? 'error' : 'warn'}`}
                  style={{ cursor: chk.targetRef ? 'pointer' : 'default' }}
                  onClick={() => chk.targetRef && props.onSelectComponent(chk.targetRef)}
                >
                  {chk.status === 'pass' ? (
                    <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : chk.status === 'fail' ? (
                    <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : (
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  )}
                  <div style={{ fontSize: 11.5 }}>
                    <div>
                      <strong>{chk.title}</strong> · {chk.status === 'pass' ? '通过' : chk.status === 'fail' ? '失败' : '尚未验证'}
                    </div>
                    <div style={{ opacity: 0.9 }}>{chk.summary}</div>
                  </div>
                </div>
              ))}
            </div>

            {props.sim.issues.map((issue) => (
              <div
                key={issue.id}
                className={`cs-alert-box ${issue.level === 'error' ? 'error' : issue.level === 'warning' ? 'warn' : 'info'}`}
                style={{ marginBottom: 5, fontSize: 11.5 }}
                onClick={() => issue.targetId && props.onSelectComponent(issue.targetId)}
              >
                <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <span className="cs-badge muted" style={{ marginRight: 5 }}>{issue.owner}</span>
                  <span className="mono" style={{ fontWeight: 700, marginRight: 6 }}>{issue.code}</span>
                  {issue.message}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
