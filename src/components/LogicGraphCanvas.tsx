import { useMemo, useState } from 'react';
import { GitBranch, Lock, Table2 } from 'lucide-react';
import { evaluateGate, getGateExpression } from '../engine/solver';
import type {
  ComponentNode,
  LogicRule,
  SimulationResult,
} from '../types/studio';

interface LogicGraphCanvasProps {
  components: ComponentNode[];
  rules: LogicRule[];
  sim: SimulationResult;
  onSelectNode: (nodeId: string) => void;
}

export function LogicGraphCanvas(props: LogicGraphCanvasProps) {
  const [showTruthTable, setShowTruthTable] = useState(true);
  const [activeRuleId, setActiveRuleId] = useState<string>(props.rules[1]?.id ?? props.rules[0]?.id ?? '');
  const compMap = useMemo(() => new Map(props.components.map((c) => [c.id, c])), [props.components]);

  const activeRule = props.rules.find((r) => r.id === activeRuleId) ?? props.rules[0];
  const targetNode = activeRule ? compMap.get(activeRule.targetId) : undefined;
  const inputNodes = activeRule
    ? (activeRule.inputs.map((id) => compMap.get(id)).filter(Boolean) as ComponentNode[])
    : [];
  const inputVals = activeRule
    ? activeRule.inputs.map((id) => ((props.sim.values[id] ?? 0) > 0 ? 1 : 0))
    : [];
  const outVal = activeRule ? ((props.sim.values[activeRule.targetId] ?? 0) > 0 ? 1 : 0) : 0;

  const unsatisfiedInputs = useMemo(() => {
    if (!activeRule || outVal > 0) return [];
    return activeRule.inputs.filter((id) => (props.sim.values[id] ?? 0) <= 0);
  }, [activeRule, outVal, props.sim.values]);

  const truthRows = useMemo(() => {
    if (!activeRule) return [];
    const n = Math.min(activeRule.inputs.length, 4);
    const total = 1 << n;
    const rows: { bits: number[]; out: 0 | 1; current: boolean }[] = [];
    for (let i = 0; i < total; i++) {
      const bits: number[] = [];
      for (let b = n - 1; b >= 0; b--) bits.push((i >> b) & 1);
      const out = evaluateGate(activeRule.gateType, bits);
      const current = bits.every((bit, idx) => bit === (inputVals[idx] ?? 0));
      rows.push({ bits, out, current });
    }
    return rows;
  }, [activeRule, inputVals]);

  const spacingY = inputNodes.length >= 4 ? 92 : 130;
  const startY = inputNodes.length >= 4 ? 76 : 145;

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: 'var(--cs-sheet)', overflow: 'hidden' }}>
      <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Read-only Header with Rule Switcher (ATS OR vs RTU READY AND) */}
        <div
          style={{
            minHeight: 40,
            background: '#FFFFFF',
            borderBottom: '1px solid var(--cs-border)',
            padding: '6px 10px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <GitBranch size={14} style={{ color: 'var(--cs-primary)', flexShrink: 0 }} />
            <strong style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>逻辑关系图（只读诊断）</strong>
            {props.rules.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`cs-btn sm ${activeRule?.id === r.id ? 'primary' : ''}`}
                onClick={() => setActiveRuleId(r.id)}
              >
                <span>{r.name} ({r.gateType})</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`cs-btn sm ${showTruthTable ? 'primary' : ''}`}
            onClick={() => setShowTruthTable(!showTruthTable)}
          >
            <Table2 size={12} />
            <span>真值表</span>
          </button>
        </div>

        {/* Read-only Permission Banner */}
        <div
          style={{
            padding: '6px 12px',
            background: '#f4f7fa',
            borderBottom: '1px solid var(--cs-border)',
            fontSize: 11.5,
            color: 'var(--cs-text-muted)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Lock size={12} />
            当前为标准远动箱变设备逻辑，仅供查看。修改基础逻辑需要工程配置权限。
          </span>
          {unsatisfiedInputs.length > 0 && (
            <span className="cs-badge fault">
              不满足条件：{unsatisfiedInputs.map((i) => `${i}=0`).join('、')}
            </span>
          )}
        </div>

        {/* Diagram SVG */}
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          <svg width="100%" height="100%" viewBox="40 20 820 430" preserveAspectRatio="xMidYMid meet" style={{ display: 'block' }}>
            <defs>
              <pattern id="cs-logic-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#E5ECF3" strokeWidth="0.9" />
              </pattern>
            </defs>
            <rect width="880" height="460" fill="url(#cs-logic-grid)" />

            {activeRule && (
              <g>
                {inputNodes.map((node, idx) => {
                  const y = startY + idx * spacingY;
                  const val = (props.sim.values[node.id] ?? 0) > 0 ? 1 : 0;
                  const gateInY = 216 - ((inputNodes.length - 1) * 14) + idx * 28;
                  const isChanged = props.sim.baselineValues[node.id] !== props.sim.values[node.id];
                  const d = `M 255 ${y} L 340 ${y} L 340 ${gateInY} L 400 ${gateInY}`;
                  return (
                    <g key={`wire-${node.id}`}>
                      <path d={d} fill="none" stroke={val ? '#15966B' : '#8D9BAE'} strokeWidth={2.5} />
                      {isChanged && (
                        <path d={d} fill="none" stroke="#EA940C" strokeWidth={2} strokeDasharray="6 5" className="cs-edge-flow" />
                      )}
                      <text x={320} y={y - 6} fontSize="10.5" fontFamily="var(--cs-font-mono)" fill={val ? '#0E7251' : '#64748B'}>
                        {val}
                      </text>
                    </g>
                  );
                })}

                <g>
                  <path d="M 560 216 L 650 216" fill="none" stroke={outVal > 0 ? '#15966B' : '#8D9BAE'} strokeWidth={3} />
                  {props.sim.baselineValues[activeRule.targetId] !== props.sim.values[activeRule.targetId] && (
                    <path d="M 560 216 L 650 216" fill="none" stroke="#EA940C" strokeWidth={2.2} strokeDasharray="6 5" className="cs-edge-flow" />
                  )}
                </g>

                {inputNodes.map((node, idx) => {
                  const y = startY + idx * spacingY;
                  const rawVal = props.sim.values[node.id] ?? 0;
                  const val = rawVal > 0 ? 1 : 0;
                  const baseVal = (props.sim.baselineValues[node.id] ?? 0) > 0 ? 1 : 0;
                  const isRoot = props.sim.rootFaultIds.has(node.id);
                  const isAffected = props.sim.affectedIds.has(node.id);
                  const stroke = isRoot ? '#DC4141' : isAffected ? '#EA940C' : val ? '#15966B' : '#8D9BAE';
                  return (
                    <g key={node.id} transform={`translate(65, ${y - 32})`} style={{ cursor: 'pointer' }} onClick={() => props.onSelectNode(node.id)}>
                      <rect width={190} height={64} rx={5} fill={isRoot ? '#FEF2F2' : isAffected ? '#FFFBEB' : '#FFFFFF'} stroke={stroke} strokeWidth={isRoot ? 2.2 : 1.5} />
                      <rect width={190} height={22} rx={4} fill={isRoot ? '#FEE2E2' : isAffected ? '#FEF3C7' : '#F1F5F9'} />
                      <text x={10} y={15} fontSize="11" fontWeight={700} fill="#203247">{node.name}</text>
                      <text x={10} y={42} fontSize="13" fontWeight={700} fontFamily="var(--cs-font-mono)" fill={stroke}>
                        {node.id} = {val} {node.unit ? `(${rawVal}${node.unit})` : ''}
                      </text>
                      <text x={10} y={56} fontSize="9.5" fill="#64748B">
                        {isRoot ? '故障根因' : baseVal !== val ? '受上游异常影响' : '信号有效'}
                      </text>
                      <circle cx={190} cy={32} r={4.5} fill="#FFFFFF" stroke={stroke} strokeWidth={1.6} />
                    </g>
                  );
                })}

                <g transform="translate(400, 142)">
                  <rect width={160} height={148} rx={6} fill="#FFFFFF" stroke="#153455" strokeWidth={2.2} />
                  <rect width={160} height={32} rx={5} fill="#153455" />
                  <text x={80} y={20} textAnchor="middle" fontSize="12" fontWeight={700} fill="#FFFFFF">
                    {activeRule.gateType} {activeRule.gateType === 'OR' ? '或门（备自投）' : '与门（只读）'}
                  </text>
                  <text x={80} y={64} textAnchor="middle" fontSize="11" fill="#64748B">
                    标准输入 ({activeRule.inputs.length})
                  </text>
                  <text x={80} y={95} textAnchor="middle" fontSize="18" fontWeight={700} fontFamily="var(--cs-font-mono)" fill={outVal > 0 ? '#15966B' : '#DC4141'}>
                    输出 = {outVal}
                  </text>
                  <text x={80} y={120} textAnchor="middle" fontSize="10" fill="#64748B">
                    {props.sim.rootFaultIds.has(activeRule.targetId) ? '设备本体故障覆写' : '标准计算规则锁定'}
                  </text>
                  <circle cx={160} cy={74} r={5.5} fill="#FFFFFF" stroke={outVal > 0 ? '#15966B' : '#8D9BAE'} strokeWidth={1.8} />
                </g>

                <g transform="translate(650, 170)" style={{ cursor: 'pointer' }} onClick={() => props.onSelectNode(activeRule.targetId)}>
                  <rect width={172} height={92} rx={6} fill={outVal > 0 ? '#E7F6F0' : '#FEF2F2'} stroke={outVal > 0 ? '#15966B' : '#DC4141'} strokeWidth={2.2} />
                  <text x={86} y={26} textAnchor="middle" fontSize="12" fontWeight={700} fill="#203247">
                    {targetNode?.name ?? activeRule.targetId}
                  </text>
                  <text x={86} y={54} textAnchor="middle" fontSize="17" fontWeight={700} fontFamily="var(--cs-font-mono)" fill={outVal > 0 ? '#0E7251' : '#DC4141'}>
                    {activeRule.targetId} = {outVal}
                  </text>
                  <text x={86} y={75} textAnchor="middle" fontSize="10.5" fill={outVal > 0 ? '#0E7251' : '#B42C2C'}>
                    {activeRule.targetId === 'ATS'
                      ? outVal > 0
                        ? '0.4kV母线持续供电'
                        : 'ATS拒动 · 低压母线失电'
                      : outVal > 0
                      ? '远动上报全站正常'
                      : '远动上报综合告警'}
                  </text>
                </g>

                <text x={65} y={432} fontSize="11" fill="#64748B">
                  {activeRule.description}
                </text>
              </g>
            )}
          </svg>
        </div>
      </div>

      {showTruthTable && activeRule && (
        <div
          style={{
            width: 224,
            background: '#FFFFFF',
            borderLeft: '1px solid var(--cs-border)',
            display: 'flex',
            flexDirection: 'column',
            flexShrink: 0,
          }}
        >
          <div className="cs-panel-head">
            <span>真值表 ({activeRule.gateType})</span>
            <span className="cs-badge muted mono">只读</span>
          </div>
          <div style={{ padding: '7px 10px', fontSize: 11, color: 'var(--cs-text-muted)', borderBottom: '1px solid var(--cs-border)' }}>
            表达式：<strong className="mono" style={{ color: 'var(--cs-text)' }}>{getGateExpression(activeRule.gateType, activeRule.inputs)}</strong>
          </div>
          <div className="cs-scroll">
            <table className="cs-table">
              <thead>
                <tr>
                  {activeRule.inputs.slice(0, 4).map((inp) => (
                    <th key={inp} className="mono" style={{ textAlign: 'center', padding: '5px 4px', fontSize: 10.5 }}>{inp}</th>
                  ))}
                  <th className="mono" style={{ textAlign: 'center', padding: '5px 4px', fontSize: 10.5 }}>{activeRule.targetId}</th>
                </tr>
              </thead>
              <tbody>
                {truthRows.map((row, idx) => (
                  <tr key={idx} style={{ background: row.current ? 'var(--cs-primary-soft)' : undefined, fontWeight: row.current ? 700 : 400, cursor: 'default' }}>
                    {row.bits.map((b, bi) => (
                      <td key={bi} className="mono" style={{ textAlign: 'center', padding: '4px', color: b ? '#0E7251' : '#64748B' }}>{b}</td>
                    ))}
                    <td className="mono" style={{ textAlign: 'center', padding: '4px', color: row.out ? '#0E7251' : '#DC4141', fontWeight: 700 }}>{row.out}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
