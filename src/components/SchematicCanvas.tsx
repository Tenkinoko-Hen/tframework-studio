import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Map as MapIcon, Maximize, Minus, MousePointerClick, Plus, RotateCcw } from 'lucide-react';
import type {
  ComponentNode,
  ConnectionEdge,
  SchematicDisplayOptions,
  SimulationResult,
} from '../types/studio';

interface SchematicCanvasProps {
  components: ComponentNode[];
  connections: ConnectionEdge[];
  sim: SimulationResult;
  selectedId: string | null;
  displayOptions: SchematicDisplayOptions;
  zoom: number;
  pan: { x: number; y: number };
  upstreamTraceIds: { nodeIds: Set<string>; edgeIds: Set<string> };
  downstreamTraceIds: { nodeIds: Set<string>; edgeIds: Set<string> };
  activeStepLimit: number | null;
  compact?: boolean;
  fitNonce?: number;
  onChangeZoomPan: (zoom: number, pan: { x: number; y: number }) => void;
  onSelectNode: (id: string | null) => void;
  onMoveNode: (id: string, pos: { x: number; y: number }) => void;
  onCommitMove: () => void;
  onContextMenuNode: (e: React.MouseEvent, nodeId: string) => void;
  onToggleDisplay: (key: keyof SchematicDisplayOptions) => void;
  onFitAll: () => void;
}

const NODE_W = 114;
const NODE_H = 46;

export function SchematicCanvas(props: SchematicCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hasAutoFittedRef = useRef(false);
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const [panning, setPanning] = useState<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  const [showMinimap, setShowMinimap] = useState(false);

  const compMap = useMemo(
    () => new Map(props.components.map((c) => [c.id, c])),
    [props.components]
  );

  const stepVisibleIds = useMemo(() => {
    if (props.activeStepLimit === null) return null;
    const set = new Set<string>();
    for (const w of props.sim.waves) {
      if (w.step <= props.activeStepLimit) {
        for (const n of w.nodes) set.add(n.id);
      }
    }
    return set;
  }, [props.activeStepLimit, props.sim.waves]);

  const fitBoundsToView = useCallback(() => {
    const el = containerRef.current;
    if (!el || props.components.length === 0) return;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    if (cw < 80 || ch < 80) return;

    let minX = 48;
    let maxX = 1068;
    let minY = 14;
    let maxY = 678;
    for (const c of props.components) {
      const halfW = c.category === 'bus' ? 160 : NODE_W / 2 + 12;
      const halfH = c.category === 'bus' ? 18 : NODE_H / 2 + 14;
      minX = Math.min(minX, c.position.x - halfW);
      maxX = Math.max(maxX, c.position.x + halfW);
      minY = Math.min(minY, c.position.y - halfH);
      maxY = Math.max(maxY, c.position.y + halfH);
    }
    const padTop = props.compact ? 16 : 48;
    const padBottom = props.compact ? 16 : 38;
    const padX = props.compact ? 18 : 22;
    const availW = Math.max(120, cw - padX * 2);
    const availH = Math.max(120, ch - padTop - padBottom);
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const fitZoom = Math.min(1.12, Math.max(0.3, Math.min(availW / contentW, availH / contentH)));
    const panX = padX + (availW - contentW * fitZoom) / 2 - minX * fitZoom;
    const panY = padTop + (availH - contentH * fitZoom) / 2 - minY * fitZoom;
    props.onChangeZoomPan(fitZoom, { x: panX, y: panY });
  }, [props.components, props.compact, props.onChangeZoomPan]);

  const fitFnRef = useRef(fitBoundsToView);
  fitFnRef.current = fitBoundsToView;

  useEffect(() => {
    if (!hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true;
      requestAnimationFrame(() => fitFnRef.current());
    }
  }, []);

  useEffect(() => {
    if (props.fitNonce !== undefined && props.fitNonce > 0) {
      requestAnimationFrame(() => fitFnRef.current());
    }
  }, [props.fitNonce]);

  useEffect(() => {
    if (!props.compact || !containerRef.current) return;
    const ro = new ResizeObserver(() => fitFnRef.current());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [props.compact]);

  const getPortCoords = (node: ComponentNode, side: 'top' | 'bottom' | 'left' | 'right') => {
    if (node.category === 'bus') {
      if (side === 'top') return { x: node.position.x, y: node.position.y - 10 };
      if (side === 'bottom') return { x: node.position.x, y: node.position.y + 10 };
    }
    if (side === 'top') return { x: node.position.x, y: node.position.y - NODE_H / 2 };
    if (side === 'bottom') return { x: node.position.x, y: node.position.y + NODE_H / 2 };
    if (side === 'left') return { x: node.position.x - NODE_W / 2, y: node.position.y };
    return { x: node.position.x + NODE_W / 2, y: node.position.y };
  };

  const computeEdgePath = (edge: ConnectionEdge) => {
    const a = compMap.get(edge.from);
    const b = compMap.get(edge.to);
    if (!a || !b) return { d: '', midX: 0, midY: 0 };

    // Busbar vertical drops (HV_BUS & LV_BUS)
    if ((a.id === 'HV_BUS' || a.id === 'LV_BUS') && Math.abs(a.position.x - b.position.x) <= 150) {
      const x1 = b.position.x;
      const y1 = a.position.y + 8;
      const x2 = b.position.x;
      const y2 = b.position.y - NODE_H / 2;
      return { d: `M ${x1} ${y1} L ${x2} ${y2}`, midX: x1, midY: (y1 + y2) / 2 };
    }

    // Step-down Transformer T1 -> 0.4kV I路主进线 Q401 clean riser corridor
    if (a.id === 'T1' && b.id === 'Q401') {
      const x1 = a.position.x + NODE_W / 2;
      const y1 = a.position.y;
      const corrX = 480;
      const x2 = b.position.x - NODE_W / 2;
      const y2 = b.position.y;
      return {
        d: `M ${x1} ${y1} L ${corrX} ${y1} L ${corrX} ${y2} L ${x2} ${y2}`,
        midX: corrX,
        midY: (y1 + y2) / 2,
      };
    }

    // T1 -> M_TR voltage telemetry branch
    if (a.id === 'T1' && b.id === 'M_TR') {
      const x1 = a.position.x - NODE_W / 2;
      const y1 = a.position.y;
      const x2 = b.position.x;
      const y2 = b.position.y - NODE_H / 2;
      return {
        d: `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2}`,
        midX: (x1 + x2) / 2,
        midY: y1,
      };
    }

    // RTU Telecontrol YX channels into READY
    if (b.id === 'READY' && a.id !== 'RTU') {
      const isBus = a.category === 'bus';
      const x1 = isBus ? a.position.x + 150 : a.position.x + NODE_W / 2;
      const y1 = a.position.y;
      const laneX = a.id === 'T1' ? 884 : a.id === 'LV_BUS' ? 896 : 908;
      const slotOffset = a.id === 'T1' ? -12 : a.id === 'LV_BUS' ? 0 : 12;
      const x2 = b.position.x - NODE_W / 2;
      const y2 = b.position.y + slotOffset;
      return {
        d: `M ${x1} ${y1} L ${laneX} ${y1} L ${laneX} ${y2} L ${x2} ${y2}`,
        midX: laneX,
        midY: y2,
      };
    }

    const pOut = a.outputPorts.find((p) => p.id === edge.fromPort) ?? a.outputPorts[0] ?? { side: 'bottom' as const };
    const pIn = b.inputPorts.find((p) => p.id === edge.toPort) ?? b.inputPorts[0] ?? { side: 'top' as const };
    const start = getPortCoords(a, pOut.side);
    const end = getPortCoords(b, pIn.side);
    if (Math.abs(start.x - end.x) < 4) {
      return { d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, midX: start.x, midY: (start.y + end.y) / 2 };
    }
    const midY = (start.y + end.y) / 2;
    return {
      d: `M ${start.x} ${start.y} L ${start.x} ${midY} L ${end.x} ${midY} L ${end.x} ${end.y}`,
      midX: (start.x + end.x) / 2,
      midY,
    };
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2.2, Math.max(0.3, props.zoom * factor));
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - props.pan.x) / props.zoom;
    const wy = (my - props.pan.y) / props.zoom;
    props.onChangeZoomPan(nextZoom, { x: mx - wx * nextZoom, y: my - wy * nextZoom });
  };

  const handlePointerDownCanvas = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    props.onSelectNode(null);
    setPanning({ startX: e.clientX, startY: e.clientY, origPanX: props.pan.x, origPanY: props.pan.y });
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (draggingNode) {
      const dx = (e.clientX - draggingNode.startX) / props.zoom;
      const dy = (e.clientY - draggingNode.startY) / props.zoom;
      const nx = Math.round((draggingNode.origX + dx) / 10) * 10;
      const ny = Math.round((draggingNode.origY + dy) / 10) * 10;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        setDraggingNode((prev) => (prev ? { ...prev, moved: true } : null));
      }
      props.onMoveNode(draggingNode.id, { x: nx, y: ny });
      return;
    }
    if (panning) {
      props.onChangeZoomPan(props.zoom, {
        x: panning.origPanX + (e.clientX - panning.startX),
        y: panning.origPanY + (e.clientY - panning.startY),
      });
    }
  };

  const handlePointerUp = () => {
    if (draggingNode) {
      if (draggingNode.moved) props.onCommitMove();
      setDraggingNode(null);
    }
    if (panning) setPanning(null);
  };

  const hoveredNode = hoverNodeId ? compMap.get(hoverNodeId) : null;

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: '100%', height: '100%', background: 'var(--cs-sheet)', overflow: 'hidden' }}
    >
      {/* Top-Left Compact Filters */}
      {!props.compact && (
        <div className="cs-canvas-filters">
          {(
            [
              ['showIds', '编号'],
              ['showStates', '状态'],
              ...(props.sim.diffs.length > 0
                ? ([
                    ['showDiff', '前后差异'],
                    ['onlyAffectedPath', '仅影响线路'],
                  ] as [keyof SchematicDisplayOptions, string][])
                : []),
            ] as [keyof SchematicDisplayOptions, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`cs-filter-chip ${props.displayOptions[key] ? 'active' : ''}`}
              onClick={() => props.onToggleDisplay(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Contextual Empty-Selection Onboarding Pill */}
      {!props.compact && !props.selectedId && props.sim.diffs.length === 0 && (
        <div className="cs-canvas-guide-pill">
          <MousePointerClick size={13} style={{ color: '#93c5fd' }} />
          <span>点击一次系统图中设备（如 FU103、QF_SIG、ATS、RTU）滑出右侧面板设故障</span>
        </div>
      )}

      {/* Top-Right Zoom & Optional Minimap Toggle */}
      <div className="cs-canvas-bar">
        <button type="button" className="cs-icon-btn" title="缩小" onClick={() => props.onChangeZoomPan(Math.max(0.3, props.zoom - 0.1), props.pan)}>
          <Minus size={13} />
        </button>
        <span className="mono" style={{ fontSize: 11, minWidth: 38, textAlign: 'center' }}>
          {Math.round(props.zoom * 100)}%
        </span>
        <button type="button" className="cs-icon-btn" title="放大" onClick={() => props.onChangeZoomPan(Math.min(2.2, props.zoom + 0.1), props.pan)}>
          <Plus size={13} />
        </button>
        <button type="button" className="cs-icon-btn" title="适应全部" onClick={() => { fitBoundsToView(); props.onFitAll(); }}>
          <Maximize size={13} />
        </button>
        <button type="button" className="cs-icon-btn" title="重置视图" onClick={() => fitBoundsToView()}>
          <RotateCcw size={13} />
        </button>
        {!props.compact && (
          <button
            type="button"
            className="cs-icon-btn"
            title={showMinimap ? '隐藏缩略导航图' : '显示缩略导航图'}
            onClick={() => setShowMinimap((v) => !v)}
            style={{ color: showMinimap ? 'var(--cs-primary)' : undefined }}
          >
            <MapIcon size={13} />
          </button>
        )}
      </div>

      {/* Interactive SVG Drawing */}
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        style={{ display: 'block', cursor: panning ? 'grabbing' : 'default' }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDownCanvas}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <defs>
          <pattern id="cs-grid-minor" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#E9EEF4" strokeWidth="0.8" />
          </pattern>
          <pattern id="cs-grid-major" width="100" height="100" patternUnits="userSpaceOnUse">
            <rect width="100" height="100" fill="url(#cs-grid-minor)" />
            <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#DFE6EE" strokeWidth="1" />
          </pattern>
          <marker id="arrow-active" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#15966B" />
          </marker>
          <marker id="arrow-hv" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#0F766E" />
          </marker>
          <marker id="arrow-inactive" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#8D9BAE" />
          </marker>
          <marker id="arrow-up" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#207AF5" />
          </marker>
          <marker id="arrow-down" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#7C3AED" />
          </marker>
        </defs>

        <g transform={`translate(${props.pan.x}, ${props.pan.y}) scale(${props.zoom})`}>
          <rect x="-800" y="-600" width="3200" height="2200" fill="url(#cs-grid-major)" />

          {/* Five Authentic Railway 10kV Box Substation Zones */}
          <ZoneFrame x={52} y={16} w={396} h={468} title="一级贯通 高压室 · 10kV 三工位环网柜 (101进线 / 102出线 / 103主变)" />
          <ZoneFrame x={144} y={496} w={304} h={124} title="一级贯通 变压器室 · 10kV / 0.4kV" />
          <ZoneFrame x={516} y={84} w={344} h={250} title="低压双电源区 · ATS 自动转换 (Ⅰ路主变 / Ⅱ路综合贯通)" />
          <ZoneFrame x={456} y={346} w={406} h={324} title="一级贯通 低压室 · 0.4kV 铁路信号与综合馈线" />
          <ZoneFrame x={906} y={412} w={152} h={228} title="远动 RTU 测控区" />

          {/* Read-only Orthogonal Electrical Connections */}
          {props.connections.map((edge) => {
            const pathInfo = computeEdgePath(edge);
            if (!pathInfo.d) return null;

            const isActive = props.sim.activeEdgeIds.has(edge.id);
            const isAffected = props.sim.affectedEdgeIds.has(edge.id);
            const isUp = props.upstreamTraceIds.edgeIds.has(edge.id);
            const isDown = props.downstreamTraceIds.edgeIds.has(edge.id);
            const baseStroke = !isActive
              ? '#8D9BAE'
              : edge.kind === 'hv'
              ? '#0F766E'
              : edge.kind === 'control'
              ? '#1D6FD8'
              : '#15966B';

            const showStepAffected =
              isAffected &&
              (stepVisibleIds === null ||
                (stepVisibleIds.has(edge.from) && stepVisibleIds.has(edge.to)));

            const dim = props.displayOptions.onlyAffectedPath && props.sim.diffs.length > 0 && !isAffected;

            return (
              <g key={edge.id} opacity={dim ? 0.14 : 1}>
                {isUp && <path d={pathInfo.d} fill="none" stroke="#207AF5" strokeWidth={4.5} opacity={0.75} markerEnd="url(#arrow-up)" />}
                {isDown && <path d={pathInfo.d} fill="none" stroke="#7C3AED" strokeWidth={4.5} opacity={0.75} markerEnd="url(#arrow-down)" />}
                <path
                  d={pathInfo.d}
                  fill="none"
                  stroke={baseStroke}
                  strokeWidth={edge.kind === 'hv' ? 2.8 : edge.kind === 'lv' ? 2.4 : 1.7}
                  strokeDasharray={edge.kind === 'control' ? '4 3' : undefined}
                  markerEnd={
                    isUp || isDown
                      ? undefined
                      : !isActive
                      ? 'url(#arrow-inactive)'
                      : edge.kind === 'hv'
                      ? 'url(#arrow-hv)'
                      : 'url(#arrow-active)'
                  }
                />
                {showStepAffected && (
                  <>
                    <path d={pathInfo.d} fill="none" stroke="#EA940C" strokeWidth={2.3} strokeDasharray="6 6" className="cs-edge-flow" />
                    <circle cx={pathInfo.midX} cy={pathInfo.midY} r={4} fill="#EA940C" stroke="#FFFFFF" strokeWidth={1.2} />
                  </>
                )}
                {edge.label && (
                  <g transform={`translate(${pathInfo.midX}, ${pathInfo.midY - 8})`}>
                    <rect x={-22} y={-8} width={44} height={14} rx={2} fill="#FAFBFD" stroke="#D4DDE7" strokeWidth={0.8} />
                    <text x={0} y={2} textAnchor="middle" fontSize="9" fontFamily="var(--cs-font-mono)" fill="#64748B">
                      {edge.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {props.components.map((node) => {
            const val = props.sim.values[node.id] ?? 0;
            const baseVal = props.sim.baselineValues[node.id] ?? 0;
            const isSelected = props.selectedId === node.id;
            const isRoot = props.sim.rootFaultIds.has(node.id);
            const isAffected = props.sim.affectedIds.has(node.id);
            const isUp = props.upstreamTraceIds.nodeIds.has(node.id);
            const isDown = props.downstreamTraceIds.nodeIds.has(node.id);
            const inStep = stepVisibleIds === null || stepVisibleIds.has(node.id);
            const dimmed =
              props.displayOptions.onlyAffectedPath &&
              props.sim.diffs.length > 0 &&
              !isRoot &&
              !isAffected;

            const showRoot = isRoot && inStep;
            const showAffected = isAffected && inStep;
            const isActiveVal = val > 0;

            const borderColor = isSelected
              ? '#1769D2'
              : showRoot
              ? '#DC4141'
              : showAffected
              ? '#EA940C'
              : isUp
              ? '#207AF5'
              : isDown
              ? '#7C3AED'
              : isActiveVal
              ? '#15966B'
              : '#8D9BAE';

            const fillBg = showRoot
              ? '#FEF2F2'
              : showAffected
              ? '#FFFBEB'
              : isSelected
              ? '#EEF5FD'
              : '#FFFFFF';

            if (node.category === 'bus') {
              const halfBus = 152;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.position.x}, ${node.position.y})`}
                  opacity={dimmed ? 0.22 : 1}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoverNodeId(node.id)}
                  onMouseLeave={() => setHoverNodeId(null)}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    props.onSelectNode(node.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    props.onContextMenuNode(e, node.id);
                  }}
                >
                  <rect
                    x={-halfBus}
                    y={-8}
                    width={halfBus * 2}
                    height={16}
                    rx={3}
                    fill={showAffected ? '#FEF3C7' : isActiveVal ? '#E7F6F0' : '#E2E8F0'}
                    stroke={borderColor}
                    strokeWidth={isSelected ? 2.5 : 1.8}
                  />
                  <line x1={-halfBus + 8} y1={0} x2={halfBus - 8} y2={0} stroke={isActiveVal ? '#15966B' : '#8D9BAE'} strokeWidth={3.5} />
                  <rect x={-96} y={-11} width={192} height={22} rx={3} fill={fillBg} stroke={borderColor} strokeWidth={1.3} />
                  <text x={0} y={4} textAnchor="middle" fontSize="11" fontWeight={700} fill="#203247">
                    {props.displayOptions.showIds ? `${node.id} ` : ''}{node.shortName}
                    {props.displayOptions.showStates ? ` · ${val}${node.unit ?? ''}` : ''}
                  </text>
                </g>
              );
            }

            const valueStr = node.unit
              ? `${val}${node.unit}`
              : node.category === 'lamp'
              ? val > 0
                ? '带电'
                : '无电'
              : `${val}`;

            return (
              <g
                key={node.id}
                transform={`translate(${node.position.x}, ${node.position.y})`}
                opacity={dimmed ? 0.2 : 1}
                style={{ cursor: 'grab' }}
                onMouseEnter={() => setHoverNodeId(node.id)}
                onMouseLeave={() => setHoverNodeId(null)}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  props.onSelectNode(node.id);
                  setDraggingNode({
                    id: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.position.x,
                    origY: node.position.y,
                    moved: false,
                  });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  props.onContextMenuNode(e, node.id);
                }}
              >
                {isSelected && (
                  <rect
                    x={-NODE_W / 2 - 4}
                    y={-NODE_H / 2 - 4}
                    width={NODE_W + 8}
                    height={NODE_H + 8}
                    rx={6}
                    fill="none"
                    stroke="#1769D2"
                    strokeWidth={1.6}
                    strokeDasharray="4 2"
                    opacity={0.85}
                  />
                )}
                <rect
                  x={-NODE_W / 2}
                  y={-NODE_H / 2}
                  width={NODE_W}
                  height={NODE_H}
                  rx={4}
                  fill={fillBg}
                  stroke={borderColor}
                  strokeWidth={showRoot || isSelected ? 2.2 : 1.4}
                />
                <g transform={`translate(${-NODE_W / 2 + 17}, 0)`}>
                  <ElectricalSymbol
                    category={node.category}
                    active={isActiveVal}
                    fault={showRoot}
                    affected={showAffected}
                    gateType={node.gateType}
                  />
                </g>
                <text x={-NODE_W / 2 + 32} y={-5} fontSize="11" fontWeight={700} fill="#203247">
                  {props.displayOptions.showIds ? node.id : node.shortName}
                </text>
                <text x={-NODE_W / 2 + 32} y={10} fontSize="9.5" fill="#64748B">
                  {props.displayOptions.showIds ? node.shortName : ''}
                </text>
                {props.displayOptions.showStates && (
                  <text
                    x={NODE_W / 2 - 5}
                    y={-NODE_H / 2 + 12}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight={700}
                    fontFamily="var(--cs-font-mono)"
                    fill={showRoot ? '#DC4141' : showAffected ? '#B45309' : isActiveVal ? '#0E7251' : '#64748B'}
                  >
                    {valueStr}
                  </text>
                )}
                {(props.displayOptions.showBaseline || (props.displayOptions.showDiff && baseVal !== val)) && (
                  <g transform={`translate(0, ${NODE_H / 2 + 12})`}>
                    <rect x={-46} y={-8} width={92} height={14} rx={2} fill="#FFFFFF" stroke={baseVal !== val ? '#EA940C' : '#D4DDE7'} strokeWidth={0.9} />
                    <text x={0} y={2} textAnchor="middle" fontSize="9" fontFamily="var(--cs-font-mono)" fill={baseVal !== val ? '#B45309' : '#64748B'}>
                      {props.displayOptions.showDiff && baseVal !== val ? `${baseVal}→${val}${node.unit ?? ''}` : `基线:${baseVal}`}
                    </text>
                  </g>
                )}
                {showRoot && (
                  <g transform={`translate(${NODE_W / 2 - 2}, ${-NODE_H / 2 - 2})`}>
                    <circle r={8} fill="#DC4141" stroke="#FFFFFF" strokeWidth={1.4} />
                    <text y={3.5} textAnchor="middle" fontSize="9.5" fontWeight={700} fill="#FFFFFF">!</text>
                  </g>
                )}
                {showAffected && !showRoot && (
                  <g transform={`translate(${NODE_W / 2 - 2}, ${-NODE_H / 2 - 2})`}>
                    <circle r={7.5} fill="#EA940C" stroke="#FFFFFF" strokeWidth={1.4} />
                    <text y={3} textAnchor="middle" fontSize="9" fontWeight={700} fill="#FFFFFF">▲</text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {hoveredNode && !draggingNode && (
        <div
          style={{
            position: 'absolute',
            left: 12,
            top: props.compact ? 10 : 48,
            background: 'rgba(21,52,85,0.92)',
            color: '#f4f7fb',
            padding: '5px 10px',
            borderRadius: 4,
            fontSize: 11.5,
            pointerEvents: 'none',
            zIndex: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span className="mono" style={{ fontWeight: 700 }}>{hoveredNode.id}</span>
          <span>{hoveredNode.name}（{hoveredNode.cabinetLabel}）</span>
          <span style={{ opacity: 0.7 }}>|</span>
          <span className="mono">当前: {props.sim.values[hoveredNode.id] ?? 0}{hoveredNode.unit ?? ''}</span>
        </div>
      )}

      {!props.compact && (
        <>
          <div className="cs-legend">
            <div className="cs-legend-item"><span className="cs-legend-swatch" style={{ background: '#0F766E' }} />10kV带电</div>
            <div className="cs-legend-item"><span className="cs-legend-swatch" style={{ background: '#15966B' }} />0.4kV带电</div>
            <div className="cs-legend-item"><span className="cs-legend-swatch" style={{ background: '#8D9BAE' }} />失压未激活</div>
            <div className="cs-legend-item"><span className="cs-legend-swatch" style={{ background: '#DC4141' }} />故障根因</div>
            <div className="cs-legend-item"><span className="cs-legend-swatch" style={{ background: '#EA940C' }} />受影响路径</div>
          </div>
          {showMinimap && (
            <div className="cs-minimap" title="工程图纸缩略导航">
              <svg width="100%" height="100%" viewBox="0 0 1120 700">
                <rect width="1120" height="700" fill="#F8FAFC" />
                {props.connections.map((e) => {
                  const a = compMap.get(e.from);
                  const b = compMap.get(e.to);
                  if (!a || !b) return null;
                  return (
                    <line
                      key={e.id}
                      x1={a.position.x}
                      y1={a.position.y}
                      x2={b.position.x}
                      y2={b.position.y}
                      stroke={props.sim.affectedEdgeIds.has(e.id) ? '#EA940C' : props.sim.activeEdgeIds.has(e.id) ? '#15966B' : '#94A3B8'}
                      strokeWidth={6}
                    />
                  );
                })}
                {props.components.map((c) => {
                  const fill = props.sim.rootFaultIds.has(c.id)
                    ? '#DC4141'
                    : props.sim.affectedIds.has(c.id)
                    ? '#EA940C'
                    : props.selectedId === c.id
                    ? '#1769D2'
                    : (props.sim.values[c.id] ?? 0) > 0
                    ? '#15966B'
                    : '#94A3B8';
                  return <rect key={c.id} x={c.position.x - 40} y={c.position.y - 16} width={80} height={32} rx={5} fill={fill} opacity={0.9} />;
                })}
              </svg>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ZoneFrame({ x, y, w, h, title }: { x: number; y: number; w: number; h: number; title: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={5} fill="rgba(237,241,245,0.34)" stroke="#D4DDE7" strokeWidth={1} strokeDasharray="5 4" />
      <text x={x + 10} y={y + 15} fontSize="10" fontWeight={600} fill="#64748B" letterSpacing="0.02em">
        {title}
      </text>
    </g>
  );
}

function ElectricalSymbol({
  category,
  active,
  fault,
  affected,
  gateType,
}: {
  category: ComponentNode['category'];
  active: boolean;
  fault: boolean;
  affected: boolean;
  gateType?: string;
}) {
  const color = fault ? '#DC4141' : affected ? '#EA940C' : active ? '#15966B' : '#64748B';
  switch (category) {
    case 'power':
      return (
        <g stroke={color} fill="none" strokeWidth={1.6}>
          <circle r={10.5} fill="#F8FAFC" />
          <path d="M -5.5 0 Q -2.8 -4.5 0 0 T 5.5 0" />
        </g>
      );
    case 'transformer':
      // Classic IEC two-winding overlapping circles symbol!
      return (
        <g stroke={color} fill="none" strokeWidth={1.6}>
          <circle cx={0} cy={-4} r={6.2} fill="rgba(255,255,255,0.6)" />
          <circle cx={0} cy={4} r={6.2} fill="rgba(255,255,255,0.6)" />
        </g>
      );
    case 'ats':
      // Dual-throw automatic transfer switch symbol (I / II -> OUT)
      return (
        <g stroke={color} fill="none" strokeWidth={1.6}>
          <circle cx={-5} cy={-5} r={1.8} fill={color} />
          <circle cx={5} cy={-5} r={1.8} fill={color} />
          <circle cx={0} cy={6} r={2} fill={color} />
          <line x1={0} y1={4} x2={active ? -4 : 4} y2={-4} strokeWidth={1.9} />
        </g>
      );
    case 'switch':
      return (
        <g stroke={color} fill="none" strokeWidth={1.8}>
          <circle cx={-6.5} cy={0} r={1.9} fill={color} />
          <circle cx={6.5} cy={0} r={1.9} fill={color} />
          <line x1={-4.5} y1={0} x2={active ? 5.5 : 2.5} y2={active ? 0 : -7.5} />
        </g>
      );
    case 'protection':
      return (
        <g stroke={color} fill="none" strokeWidth={1.6}>
          <rect x={-8.5} y={-4.8} width={17} height={9.6} rx={1} fill={fault ? '#FEE2E2' : '#FFFFFF'} />
          <line x1={-11} y1={0} x2={11} y2={0} strokeWidth={fault ? 0.6 : 1.3} strokeDasharray={fault ? '2 2' : undefined} />
        </g>
      );
    case 'testpoint':
      return (
        <g stroke={color} fill="none" strokeWidth={1.6}>
          <circle r={6.8} fill="#FFFFFF" />
          <circle r={2.4} fill={color} />
        </g>
      );
    case 'lamp':
      return (
        <g stroke={color} strokeWidth={1.5}>
          <circle r={9} fill={active && !fault ? '#15966B' : '#E2E8F0'} opacity={active && !fault ? 0.25 : 1} />
          <circle r={5.5} fill={active && !fault ? '#15966B' : '#CBD5E1'} stroke={color} />
        </g>
      );
    case 'meter':
      return (
        <g stroke={color} fill="#FFFFFF" strokeWidth={1.5}>
          <rect x={-9.5} y={-7.5} width={19} height={15} rx={2} />
          <line x1={-5.5} y1={-2.5} x2={5.5} y2={-2.5} strokeWidth={1.2} />
          <line x1={-5.5} y1={2} x2={3} y2={2} strokeWidth={1.2} />
        </g>
      );
    case 'logic':
    case 'status':
      return (
        <g stroke={color} fill="#FFFFFF" strokeWidth={1.5}>
          <rect x={-9.5} y={-8.5} width={19} height={17} rx={2} />
          <text x={0} y={3} textAnchor="middle" fontSize="7.5" fontWeight={700} fill={color} stroke="none" fontFamily="var(--cs-font-mono)">
            {gateType ? gateType.slice(0, 2) : '&'}
          </text>
        </g>
      );
    default:
      return (
        <g stroke={color} fill="#FFFFFF" strokeWidth={1.5}>
          <polygon points="0,-8.5 8.5,0 0,8.5 -8.5,0" />
        </g>
      );
  }
}
