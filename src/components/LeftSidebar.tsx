import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Box,
  ChevronDown,
  ChevronRight,
  FolderTree,
  GraduationCap,
  PanelLeftClose,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  ComponentNode,
  FaultScenario,
  SimulationResult,
  TrainingModule,
} from '../types/studio';

interface LeftSidebarProps {
  width: number;
  projectName: string;
  components: ComponentNode[];
  faults: FaultScenario[];
  trainingModules: TrainingModule[];
  selectedId: string | null;
  activeFaultId: string;
  sim: SimulationResult;
  onCollapse: () => void;
  onSelectComponent: (id: string) => void;
  onFocus3D: (id: string) => void;
  onLoadFault: (faultId: string) => void;
  onOpenModule: (modId: string, mode: 'learning' | 'practice' | 'assessment') => void;
  onContextMenuNode: (e: React.MouseEvent, nodeId: string) => void;
}

const ZONE_ORDER: { id: string; label: string }[] = [
  { id: 'hv', label: '高压区域（10kV环网室）' },
  { id: 'tr', label: '变压器区（10/0.4kV室）' },
  { id: 'ats', label: 'ATS区域（双电源切换）' },
  { id: 'lv', label: '低压区域（0.4kV馈线室）' },
  { id: 'rtu', label: 'RTU区域（远动测控）' },
];

export function LeftSidebar(props: LeftSidebarProps) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    root: true,
    hv: false,
    tr: false,
    ats: false,
    lv: false,
    rtu: false,
    faults: true,
    modules: true,
  });

  const q = query.trim().toLowerCase();
  const toggle = (key: string) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  useEffect(() => {
    if (!props.selectedId) return;
    const node = props.components.find((c) => c.id === props.selectedId);
    if (node) {
      setExpanded((prev) => (prev[node.zone] ? prev : { ...prev, [node.zone]: true }));
    }
  }, [props.selectedId, props.components]);

  const filteredComponents = useMemo(() => {
    if (!q) return props.components;
    return props.components.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.shortName.toLowerCase().includes(q) ||
        c.cabinetLabel.toLowerCase().includes(q)
    );
  }, [props.components, q]);

  const filteredFaults = useMemo(() => {
    if (!q) return props.faults;
    return props.faults.filter(
      (f) => f.id.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
    );
  }, [props.faults, q]);

  const getDotClass = (id: string) => {
    if (props.sim.rootFaultIds.has(id)) return 'fault';
    if (props.sim.affectedIds.has(id)) return 'affected';
    return (props.sim.values[id] ?? 0) > 0 ? 'normal' : 'inactive';
  };

  return (
    <aside className="cs-sidebar" style={{ width: props.width }}>
      <div className="cs-panel-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <FolderTree size={13} style={{ color: 'var(--cs-primary)' }} />
          工程导航
        </span>
        <button type="button" className="cs-icon-btn" title="折叠左侧面板" onClick={props.onCollapse}>
          <PanelLeftClose size={13} />
        </button>
      </div>

      <div className="cs-search-box">
        <Search size={13} className="cs-search-icon" />
        <input
          type="text"
          className="cs-search-input"
          placeholder="搜索柜号、设备编号或名称..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="cs-scroll">
        <div className="cs-tree-group-header" onClick={() => toggle('root')}>
          {expanded.root ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Box size={13} style={{ color: 'var(--cs-primary)' }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {props.projectName}
          </span>
        </div>

        {expanded.root && (
          <div style={{ paddingLeft: 8 }}>
            {/* 故障场景 */}
            <div>
              <div className="cs-tree-group-header" onClick={() => toggle('faults')}>
                {expanded.faults ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <ShieldAlert size={12} style={{ color: 'var(--cs-fault)' }} />
                <span style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--cs-text-muted)' }}>
                  故障场景
                </span>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--cs-text-subtle)' }}>
                  {filteredFaults.length + 1}
                </span>
              </div>
              {(expanded.faults || Boolean(q)) && (
                <>
                  <div
                    className={`cs-tree-item ${props.activeFaultId === 'NORMAL' ? 'selected' : ''}`}
                    onClick={() => props.onLoadFault('NORMAL')}
                  >
                    <span className="cs-node-main">
                      <span className="cs-status-dot normal" />
                      <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>NORMAL</span>
                      <span className="cs-node-name">正常运行基线</span>
                    </span>
                  </div>
                  {filteredFaults.map((f) => (
                    <div
                      key={f.id}
                      className={`cs-tree-item ${props.activeFaultId === f.id ? 'selected' : ''}`}
                      onClick={() => props.onLoadFault(f.id)}
                      title={`载入 ${f.id} ${f.name}`}
                    >
                      <span className="cs-node-main">
                        <Activity size={11} style={{ color: 'var(--cs-fault)', flexShrink: 0 }} />
                        <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>{f.id}</span>
                        <span className="cs-node-name">{f.name}</span>
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* 培训模块 */}
            <div>
              <div className="cs-tree-group-header" onClick={() => toggle('modules')}>
                {expanded.modules ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <GraduationCap size={12} style={{ color: 'var(--cs-primary)' }} />
                <span style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--cs-text-muted)' }}>
                  培训模块
                </span>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--cs-text-subtle)' }}>
                  {props.trainingModules.length}
                </span>
              </div>
              {expanded.modules &&
                props.trainingModules.map((mod) => (
                  <div
                    key={mod.id}
                    className="cs-tree-item"
                    onClick={() => props.onOpenModule(mod.id, mod.modes[0] ?? 'learning')}
                    title="点击进入学员端预览界面"
                  >
                    <span className="cs-node-main">
                      <GraduationCap size={11} style={{ color: 'var(--cs-primary)', flexShrink: 0 }} />
                      <span className="cs-node-name">{mod.name}</span>
                    </span>
                    <span className="cs-badge muted" style={{ fontSize: 10 }}>
                      v{mod.version}
                    </span>
                  </div>
                ))}
            </div>

            {/* 五大远动箱变设备分区 */}
            <div style={{ marginTop: 4, paddingTop: 4, borderTop: '1px solid #edf2f7', paddingBottom: 10 }}>
              <div style={{ padding: '3px 8px', fontSize: 10.5, fontWeight: 600, color: 'var(--cs-text-subtle)' }}>
                箱变五大功能区（点击展开）
              </div>
              {ZONE_ORDER.map((z) => {
                const items = filteredComponents.filter((c) => c.zone === z.id);
                if (items.length === 0) return null;
                const rootCount = items.filter((c) => props.sim.rootFaultIds.has(c.id)).length;
                const affCount = items.filter((c) => props.sim.affectedIds.has(c.id)).length;
                const isOpen = expanded[z.id] || Boolean(q);
                return (
                  <div key={z.id}>
                    <div className="cs-tree-group-header" onClick={() => toggle(z.id)}>
                      {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      <span style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--cs-text-muted)' }}>
                        {z.label}
                      </span>
                      <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {rootCount > 0 && <span className="cs-status-dot fault" title={`${rootCount} 个故障根因`} />}
                        {affCount > 0 && <span className="cs-status-dot affected" title={`${affCount} 个受影响节点`} />}
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--cs-text-subtle)' }}>
                          {items.length}
                        </span>
                      </span>
                    </div>
                    {isOpen &&
                      items.map((node) => {
                        const val = props.sim.values[node.id] ?? 0;
                        const canFault = node.allowedFaults.length > 0;
                        return (
                          <div
                            key={node.id}
                            className={`cs-tree-item ${props.selectedId === node.id ? 'selected' : ''}`}
                            onClick={() => props.onSelectComponent(node.id)}
                            onDoubleClick={() => props.onFocus3D(node.id)}
                            onContextMenu={(e) => props.onContextMenuNode(e, node.id)}
                            title={`${node.id} ${node.name} (${node.cabinetLabel})${canFault ? ' · 可设故障' : ' · 只读'} · 双击定位3D`}
                          >
                            <span className="cs-node-main">
                              <span className={`cs-status-dot ${getDotClass(node.id)}`} />
                              <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                                {node.id}
                              </span>
                              <span className="cs-node-name" style={{ color: 'var(--cs-text-muted)' }}>
                                {node.shortName}
                              </span>
                            </span>
                            <span
                              className="mono"
                              style={{
                                fontSize: 10.5,
                                color: props.sim.rootFaultIds.has(node.id)
                                  ? 'var(--cs-fault)'
                                  : props.sim.affectedIds.has(node.id)
                                  ? '#a36200'
                                  : 'var(--cs-text-subtle)',
                              }}
                            >
                              {val}{node.unit ?? ''}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
