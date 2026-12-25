import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Lock,
  PanelRightClose,
  Pin,
  PinOff,
  Play,
  RefreshCcw,
  RotateCcw,
  Save,
  Waypoints,
  XCircle,
} from 'lucide-react';
import { ZONE_LABELS } from '../data/defaultProject';
import { getGateExpression } from '../engine/solver';
import type {
  ComponentNode,
  ConnectionEdge,
  FaultOverride,
  LogicRule,
  SimulationResult,
  ViewMode,
  WorkMode,
} from '../types/studio';

interface InspectorPanelProps {
  width: number;
  pinned: boolean;
  viewMode: ViewMode;
  workMode: WorkMode;
  components: ComponentNode[];
  connections: ConnectionEdge[];
  rules: LogicRule[];
  selectedNodeId: string | null;
  configDraftOverrides: FaultOverride[];
  runtimeOverrides: FaultOverride[];
  sim: SimulationResult;
  onTogglePin: () => void;
  onCollapse: () => void;
  onSelectNode: (id: string) => void;
  onApplyFaultConfig: (targetId: string, override: FaultOverride | null, enterTrial: boolean) => void;
  onRestartFault: () => void;
  onResetNormal: () => void;
  onDiscardRuntime: () => void;
  onOpenSaveFault: () => void;
  onTraceDownstream: (id: string) => void;
  onTraceUpstream: (id: string) => void;
  onFocus3D: (id: string) => void;
}

export function InspectorPanel(props: InspectorPanelProps) {
  const node = useMemo(
    () => props.components.find((c) => c.id === props.selectedNodeId) ?? null,
    [props.components, props.selectedNodeId]
  );

  const rule = useMemo(() => {
    if (node) return props.rules.find((r) => r.targetId === node.id) ?? null;
    if (props.viewMode === 'logic') return props.rules[0] ?? null;
    return null;
  }, [props.rules, node, props.viewMode]);

  const savedDraftOv = useMemo(() => {
    if (!node) return undefined;
    return props.configDraftOverrides.find((o) => o.targetId === node.id);
  }, [node, props.configDraftOverrides]);

  const runtimeOv = useMemo(() => {
    if (!node) return undefined;
    return props.runtimeOverrides.find((o) => o.targetId === node.id);
  }, [node, props.runtimeOverrides]);

  const [selectedCode, setSelectedCode] = useState<'normal' | 'force0' | 'force1' | 'param_drop'>('normal');
  const [paramNote, setParamNote] = useState('');

  // Progressive disclosure inside inspector: keep core fault authoring expanded;
  // fold secondary telemetry/relations/3D details until clicked!
  const [openSec, setOpenSec] = useState<{ s2: boolean; s5: boolean; s6: boolean }>({
    s2: false,
    s5: false,
    s6: false,
  });

  useEffect(() => {
    if (!savedDraftOv) {
      setSelectedCode('normal');
      setParamNote('');
    } else {
      setSelectedCode(savedDraftOv.faultCode ?? (savedDraftOv.value === 0 ? 'force0' : 'force1'));
      setParamNote(savedDraftOv.paramNote ?? '');
    }
  }, [node?.id, savedDraftOv?.faultCode, savedDraftOv?.value, savedDraftOv?.paramNote]);

  const upstreamIds = useMemo(() => {
    if (!node) return [];
    return Array.from(new Set(props.connections.filter((e) => e.to === node.id).map((e) => e.from)));
  }, [node, props.connections]);

  const downstreamIds = useMemo(() => {
    if (!node) return [];
    return Array.from(new Set(props.connections.filter((e) => e.from === node.id).map((e) => e.to)));
  }, [node, props.connections]);

  const buildDraftOverride = (): FaultOverride | null => {
    if (!node || selectedCode === 'normal') return null;
    const opt = node.allowedFaults.find((f) => f.code === selectedCode);
    if (!opt) return null;
    return {
      targetId: node.id,
      value: opt.value,
      faultCode: opt.code,
      paramNote: paramNote.trim() || undefined,
    };
  };

  const renderStatusBadge = (n: ComponentNode) => {
    if (props.sim.rootFaultIds.has(n.id)) return <span className="cs-badge fault">故障根因</span>;
    if (props.sim.directAffectedIds.has(n.id)) return <span className="cs-badge affected">直接影响</span>;
    if (props.sim.indirectAffectedIds.has(n.id)) return <span className="cs-badge affected">间接影响</span>;
    if ((props.sim.values[n.id] ?? 0) > 0) return <span className="cs-badge normal">正常激活</span>;
    return <span className="cs-badge muted">未激活</span>;
  };

  return (
    <aside className="cs-sidebar" style={{ width: props.width }}>
      <div className="cs-panel-head">
        <span>{node ? `组件属性 · ${node.id}` : '组件属性'}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            className="cs-icon-btn"
            title={props.pinned ? '取消固定（点击画布空白处自动收起）' : '固定属性面板常驻'}
            onClick={props.onTogglePin}
            style={{ color: props.pinned ? 'var(--cs-primary)' : undefined }}
          >
            {props.pinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button type="button" className="cs-icon-btn" title="收起属性面板" onClick={props.onCollapse}>
            <PanelRightClose size={13} />
          </button>
        </div>
      </div>

      <div className="cs-scroll">
        {props.workMode === 'runtime' && (
          <div className="cs-inspector-section" style={{ background: '#fef5e6' }}>
            <div style={{ fontSize: 11.5, color: '#874f00', fontWeight: 600, marginBottom: 4 }}>
              当前处于独立试运行态
            </div>
            <div style={{ fontSize: 11, color: '#874f00', marginBottom: 6 }}>
              临时操作不会污染正式故障配置。
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="cs-btn sm" style={{ flex: 1 }} onClick={props.onRestartFault}>
                <RefreshCcw size={11} />
                <span>重开故障</span>
              </button>
              <button type="button" className="cs-btn sm danger" style={{ flex: 1 }} onClick={props.onDiscardRuntime}>
                <XCircle size={11} />
                <span>退出试运行</span>
              </button>
            </div>
          </div>
        )}

        {props.viewMode === 'logic' && rule && (
          <div className="cs-inspector-section">
            <div className="cs-inspector-title">
              <span>标准门逻辑（只读）</span>
              <Lock size={12} />
            </div>
            <div className="cs-alert-box info" style={{ marginBottom: 8, fontSize: 11 }}>
              <div>当前为标准设备逻辑，仅供查看。修改基础逻辑需要工程配置权限。</div>
            </div>
            <div className="cs-kv-grid">
              <span className="cs-kv-label">规则名称</span>
              <span className="cs-kv-val">{rule.name}</span>
              <span className="cs-kv-label">表达式</span>
              <span className="cs-kv-val mono" style={{ fontSize: 11 }}>
                {getGateExpression(rule.gateType, rule.inputs)}
              </span>
              <span className="cs-kv-label">当前输出</span>
              <span className="cs-kv-val mono" style={{ color: (props.sim.values[rule.targetId] ?? 0) > 0 ? '#0E7251' : '#DC4141' }}>
                {props.sim.values[rule.targetId] ?? 0}
              </span>
            </div>
          </div>
        )}

        {node ? (
          <>
            {/* 1. 基础属性（只读 · 紧凑概览常开） */}
            <div className="cs-inspector-section">
              <div className="cs-inspector-title">
                <span>1. 基础属性（只读）</span>
                {renderStatusBadge(node)}
              </div>
              <div className="cs-kv-grid">
                <span className="cs-kv-label">设备名称</span>
                <span className="cs-kv-val">{node.name}</span>
                <span className="cs-kv-label">编号 / 等级</span>
                <span className="cs-kv-val">
                  <span className="mono">{node.id}</span> · <span className="cs-badge muted" style={{ fontSize: 10 }}>{node.voltageLevel}</span>
                </span>
                <span className="cs-kv-label">所属舱室</span>
                <span className="cs-kv-val">{node.cabinetLabel}</span>
                <span className="cs-kv-label">功能分区</span>
                <span className="cs-kv-val">{ZONE_LABELS[node.zone] ?? node.zone}</span>
              </div>
            </div>

            {/* 3 & 4. 核心任务前置：故障配置与参数（常开） */}
            <div className="cs-inspector-section">
              <div className="cs-inspector-title">3. 允许设置的故障类型（可编辑）</div>
              {node.allowedFaults.length === 0 ? (
                <div style={{ fontSize: 11.5, color: 'var(--cs-text-muted)', padding: '6px 8px', background: 'var(--cs-panel-subtle)', borderRadius: 4 }}>
                  该组件为只读监测/汇流节点，标准模板未开放直接故障注入（受上游状态驱动）。
                </div>
              ) : (
                <>
                  <label className={`cs-radio-card ${selectedCode === 'normal' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name={`fault-${node.id}`}
                      checked={selectedCode === 'normal'}
                      onChange={() => setSelectedCode('normal')}
                    />
                    <span>正常（不注入故障）</span>
                  </label>
                  {node.allowedFaults.map((opt) => (
                    <label
                      key={opt.code}
                      className={`cs-radio-card ${selectedCode === opt.code ? 'fault-active' : ''}`}
                      title={opt.description}
                    >
                      <input
                        type="radio"
                        name={`fault-${node.id}`}
                        checked={selectedCode === opt.code}
                        onChange={() => setSelectedCode(opt.code)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </>
              )}
            </div>

            {node.allowedFaults.length > 0 && (
              <div className="cs-inspector-section">
                <div className="cs-inspector-title">4. 故障参数与试运行</div>
                {selectedCode !== 'normal' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 8 }}>
                    <div style={{ fontSize: 11.5, color: 'var(--cs-text-muted)' }}>
                      {node.allowedFaults.find((o) => o.code === selectedCode)?.description}
                    </div>
                    <input
                      className="cs-input"
                      placeholder="参数备注（可选，随故障定义保存）"
                      value={paramNote}
                      onChange={(e) => setParamNote(e.target.value)}
                    />
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <button
                    type="button"
                    className="cs-btn primary"
                    onClick={() => props.onApplyFaultConfig(node.id, buildDraftOverride(), true)}
                  >
                    <Play size={13} />
                    <span>应用并试运行</span>
                  </button>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    <button
                      type="button"
                      className="cs-btn sm"
                      onClick={() => {
                        setSelectedCode('normal');
                        setParamNote('');
                        props.onApplyFaultConfig(node.id, null, false);
                      }}
                    >
                      <RotateCcw size={12} />
                      <span>恢复正常</span>
                    </button>
                    <button type="button" className="cs-btn sm" style={{ whiteSpace: 'nowrap' }} onClick={props.onOpenSaveFault}>
                      <Save size={12} style={{ flexShrink: 0 }} />
                      <span>保存故障</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 2. 实时运行状态（按需折叠，标题行保留实时数值！） */}
            <div className="cs-inspector-section">
              <button
                type="button"
                className="cs-inspector-toggle"
                onClick={() => setOpenSec((p) => ({ ...p, s2: !p.s2 }))}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {openSec.s2 ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span>2. 实时运行状态（只读）</span>
                </span>
                <span className="mono" style={{ color: 'var(--cs-text)', fontWeight: 700 }}>
                  当前 {props.sim.values[node.id] ?? 0}{node.unit ?? ''} / 基线 {props.sim.baselineValues[node.id] ?? 0}{node.unit ?? ''}
                </span>
              </button>
              {openSec.s2 && (
                <div className="cs-kv-grid" style={{ marginTop: 8 }}>
                  <span className="cs-kv-label">输入端口</span>
                  <span className="cs-kv-val mono">
                    {upstreamIds.length > 0 ? upstreamIds.map((id) => `${id}=${props.sim.values[id] ?? 0}`).join(', ') : '无'}
                  </span>
                  <span className="cs-kv-label">正常基线</span>
                  <span className="cs-kv-val mono">{props.sim.baselineValues[node.id] ?? 0}{node.unit ?? ''}</span>
                  <span className="cs-kv-label">当前求解值</span>
                  <span className="cs-kv-val mono" style={{ fontWeight: 700 }}>{props.sim.values[node.id] ?? 0}{node.unit ?? ''}</span>
                  {props.workMode === 'runtime' && (
                    <>
                      <span className="cs-kv-label">配置态覆写</span>
                      <span className="cs-kv-val mono">{savedDraftOv ? `${savedDraftOv.value}` : '无'}</span>
                      <span className="cs-kv-label">试运行覆写</span>
                      <span className="cs-kv-val mono">{runtimeOv ? `${runtimeOv.value}` : '无'}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 5. 上下游关联影响（按需折叠 + 快捷追踪） */}
            <div className="cs-inspector-section">
              <button
                type="button"
                className="cs-inspector-toggle"
                onClick={() => setOpenSec((p) => ({ ...p, s5: !p.s5 }))}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {openSec.s5 ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span>5. 上下游关联影响</span>
                </span>
                <span className="mono" style={{ fontSize: 10.5 }}>
                  上游 {upstreamIds.length} · 下游 {downstreamIds.length}
                </span>
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 7 }}>
                <button type="button" className="cs-btn sm" onClick={() => props.onTraceUpstream(node.id)}>
                  <Waypoints size={12} />
                  <span>追踪上游</span>
                </button>
                <button type="button" className="cs-btn sm" onClick={() => props.onTraceDownstream(node.id)}>
                  <Waypoints size={12} />
                  <span>查看影响范围</span>
                </button>
              </div>
              {openSec.s5 && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ fontSize: 11, color: 'var(--cs-text-muted)', marginBottom: 3 }}>上游来源：</div>
                  {upstreamIds.length > 0 ? upstreamIds.map((id) => (
                    <button key={id} type="button" className="cs-chip-link" onClick={() => props.onSelectNode(id)}>{id}</button>
                  )) : <span style={{ fontSize: 11, color: 'var(--cs-text-subtle)' }}>无（源端）</span>}
                  <div style={{ fontSize: 11, color: 'var(--cs-text-muted)', margin: '6px 0 3px' }}>下游节点：</div>
                  {downstreamIds.length > 0 ? downstreamIds.map((id) => (
                    <button key={id} type="button" className="cs-chip-link" onClick={() => props.onSelectNode(id)}>{id}</button>
                  )) : <span style={{ fontSize: 11, color: 'var(--cs-text-subtle)' }}>无（终端）</span>}
                </div>
              )}
            </div>

            {/* 6. 关联三维对象（按需折叠 + 一键定位） */}
            <div className="cs-inspector-section">
              <button
                type="button"
                className="cs-inspector-toggle"
                onClick={() => setOpenSec((p) => ({ ...p, s6: !p.s6 }))}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {openSec.s6 ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span>6. 关联三维对象</span>
                </span>
                {node.modelBinding?.bound ? <span className="cs-badge normal">已绑定</span> : <span className="cs-badge muted">未绑定</span>}
              </button>
              <button
                type="button"
                className="cs-btn sm"
                style={{ width: '100%', marginTop: 7 }}
                disabled={!node.modelBinding?.bound}
                onClick={() => props.onFocus3D(node.id)}
              >
                <Box size={12} />
                <span>定位三维对象</span>
              </button>
              {openSec.s6 && node.modelBinding?.bound && (
                <div className="cs-kv-grid" style={{ marginTop: 7 }}>
                  <span className="cs-kv-label">业务标识</span>
                  <span className="cs-kv-val mono" style={{ fontSize: 11 }}>{node.modelBinding.meshId}</span>
                  <span className="cs-kv-label">模型部位</span>
                  <span className="cs-kv-val">{node.modelBinding.label}</span>
                </div>
              )}
            </div>
          </>
        ) : (
          <div style={{ padding: 16, color: 'var(--cs-text-muted)', fontSize: 12 }}>
            在图纸或工程导航中点击任一组件（如 <span className="mono">FU1</span>、<span className="mono">K1</span>），在此查看属性并设置允许的故障根因。
          </div>
        )}
      </div>
    </aside>
  );
}
