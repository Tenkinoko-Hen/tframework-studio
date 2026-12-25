import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  CheckCircle2,
  ChevronUp,
  Columns2,
  Gauge,
  GitBranch,
  Maximize2,
  Minimize2,
  PanelLeftOpen,
  PanelRightOpen,
  Play,
  RefreshCcw,
  Save,
  StepForward,
  XCircle,
  Zap,
} from 'lucide-react';
import { createDefaultProject } from './data/defaultProject';
import { exportFaultJSON, exportSchematicSVG } from './engine/exporters';
import { downloadProjectConfigJSON, importPackageFile } from './engine/modulePack';
import { getDownstreamChain, getUpstreamChain, solveProject } from './engine/solver';
import { runFourExportChecks } from './engine/validator';
import type {
  BottomTab,
  FaultOverride,
  FaultScenario,
  OperationLog,
  ProjectData,
  SchematicDisplayOptions,
  TrainingMode,
  TrainingModule,
  ViewMode,
  WorkMode,
  WorkspaceSurface,
  InspectionTool,
} from './types/studio';
import { BottomPanel } from './components/BottomPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftSidebar } from './components/LeftSidebar';
import { LogicGraphCanvas } from './components/LogicGraphCanvas';
import { MenuBar } from './components/MenuBar';
import { ExportPackModal, FaultCompareModal, HelpModal, SaveFaultModal } from './components/Modals';
import { ModulePreviewModal } from './components/ModulePreviewModal';
import { ModuleWizardModal } from './components/ModuleWizardModal';
import { PortalHome } from './components/PortalHome';
import { SchematicCanvas } from './components/SchematicCanvas';
import { StatusBar } from './components/StatusBar';
import { Substation3D } from './components/Substation3D';
import { Toolbar } from './components/Toolbar';

const STORAGE_KEY = 'tframework_studio_v21_rail_project';
const PORTAL_PREF_KEY = 'tframework_studio_v2_default_portal';

interface RuntimeSession {
  activeFaultId: string;
  initialOverrides: FaultOverride[];
  overrides: FaultOverride[];
  events: { time: string; targetId: string; action: string; detail: string }[];
  doorResetNonce: number;
}

interface Toast {
  id: number;
  text: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

function loadInitialProject(): ProjectData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ProjectData;
      if (p.schemaVersion === 'tf-studio-2.1' && Array.isArray(p.components) && Array.isArray(p.faults)) {
        return p;
      }
    }
  } catch {
    // fallback to clean standard template
  }
  return createDefaultProject();
}

function loadDefaultPortalPref(): boolean {
  try {
    const raw = localStorage.getItem(PORTAL_PREF_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export default function App() {
  /* ===== Dual Surface: Portal Home vs. Canvas-First Workbench ===== */
  const [defaultOpenPortal, setDefaultOpenPortal] = useState<boolean>(() => loadDefaultPortalPref());
  const [surface, setSurface] = useState<WorkspaceSurface>(() => (loadDefaultPortalPref() ? 'portal' : 'workbench'));

  /* ===== Layer 1 & 2: Base Template + Formal Config State ===== */
  const [project, setProject] = useState<ProjectData>(() => loadInitialProject());
  const [undoStack, setUndoStack] = useState<ProjectData[]>([]);
  const [redoStack, setRedoStack] = useState<ProjectData[]>([]);
  const [isDirty, setIsDirty] = useState(false);

  const [selectedFaultId, setSelectedFaultId] = useState<string>('NORMAL');
  const [configDraftOverrides, setConfigDraftOverrides] = useState<FaultOverride[]>([]);

  /* ===== Layer 3: Isolated Temporary Trial Runtime Session ===== */
  const [runtimeSession, setRuntimeSession] = useState<RuntimeSession | null>(null);
  const workMode: WorkMode = runtimeSession ? 'runtime' : 'config';
  const effectiveOverrides = runtimeSession ? runtimeSession.overrides : configDraftOverrides;

  // Navigation & Canvas-First Contextual Panels
  const [viewMode, setViewMode] = useState<ViewMode>('schematic');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focus3DRequest, setFocus3DRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [traceMode, setTraceMode] = useState<{ kind: 'up' | 'down'; id: string } | null>(null);
  const [activeTool, setActiveTool] = useState<InspectionTool>('none');
  const [wearingGloves, setWearingGloves] = useState(false);

  // Progressive drawers: Right Inspector & Bottom Analysis start collapsed on clean canvas!
  const [bottomTab, setBottomTab] = useState<BottomTab>('changes');
  const [leftWidth, setLeftWidth] = useState(228);
  const [rightWidth, setRightWidth] = useState(296);
  const [bottomHeight, setBottomHeight] = useState(220);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(true);
  const [rightPinned, setRightPinned] = useState(false);
  const [bottomCollapsed, setBottomCollapsed] = useState(true);
  const [bottomMax, setBottomMax] = useState(false);
  const [canvasFullscreen, setCanvasFullscreen] = useState(false);
  const [linkedSplitPct, setLinkedSplitPct] = useState(50);

  // Schematic transform & filters
  const [zoom, setZoom] = useState(0.58);
  const [pan, setPan] = useState({ x: 24, y: 12 });
  const [linkedZoom, setLinkedZoom] = useState(0.42);
  const [linkedPan, setLinkedPan] = useState({ x: 10, y: 10 });
  const [mainFitNonce, setMainFitNonce] = useState(0);
  const [linkedFitNonce, setLinkedFitNonce] = useState(0);
  const [displayOptions, setDisplayOptions] = useState<SchematicDisplayOptions>({
    showIds: true,
    showStates: true,
    onlyAffectedPath: false,
    showBaseline: false,
    showDiff: true,
  });

  // Playback & notifications
  const [activeStepLimit, setActiveStepLimit] = useState<number | null>(null);
  const [isSimPlaying, setIsSimPlaying] = useState(false);
  const [logs, setLogs] = useState<OperationLog[]>([
    {
      id: 'init-1',
      timestamp: new Date().toLocaleTimeString('zh-CN'),
      action: '加载标准模板',
      detail: '已载入「铁路电力远动箱变（一级贯通）」（RIG-RAIL-BOXSUB-10KV v2.1.0）。',
      scope: 'config',
      level: 'success',
    },
  ]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Modals
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const [showSaveFaultModal, setShowSaveFaultModal] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [wizardState, setWizardState] = useState<{ open: boolean; faultId?: string }>({ open: false });
  const [previewState, setPreviewState] = useState<{ modId: string; mode: TrainingMode } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragSnapshotRef = useRef<ProjectData | null>(null);

  const pushToast = useCallback((text: string, level: Toast['level'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text, level }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200);
  }, []);

  const addLog = useCallback(
    (action: string, detail: string, scope: OperationLog['scope'], targetId?: string, level: OperationLog['level'] = 'info') => {
      setLogs((prev) => [
        { id: `${Date.now()}-${Math.random()}`, timestamp: new Date().toLocaleTimeString('zh-CN'), action, detail, scope, targetId, level },
        ...prev.slice(0, 99),
      ]);
    },
    []
  );

  const mutateProject = useCallback((updater: (prev: ProjectData) => ProjectData, markDirty = true) => {
    setProject((prev) => {
      setUndoStack((u) => [...u.slice(-29), prev]);
      setRedoStack([]);
      return updater(prev);
    });
    if (markDirty) setIsDirty(true);
  }, []);

  // Contextual Selection Handler: auto-opens Inspector on node click; auto-collapses on empty click unless pinned
  const handleSelectNode = useCallback(
    (id: string | null) => {
      setSelectedNodeId(id);
      if (id !== null) {
        setRightCollapsed(false);
      } else if (!rightPinned && viewMode !== 'logic') {
        setRightCollapsed(true);
      }
    },
    [rightPinned, viewMode]
  );

  const handleChangeSurface = useCallback((next: WorkspaceSurface) => {
    setSurface(next);
    if (next === 'workbench') {
      setMainFitNonce((n) => n + 1);
      setLinkedFitNonce((n) => n + 1);
    }
  }, []);

  const handleToggleDefaultPortal = (val: boolean) => {
    setDefaultOpenPortal(val);
    try {
      localStorage.setItem(PORTAL_PREF_KEY, String(val));
    } catch {
      // ignore
    }
  };

  // Solve simulation strictly from standard topology + effectiveOverrides
  const sim = useMemo(() => solveProject(project, effectiveOverrides), [project, effectiveOverrides]);

  const activeFaultObj = useMemo(
    () => project.faults.find((f) => f.id === selectedFaultId),
    [project.faults, selectedFaultId]
  );

  const fourChecks = useMemo(() => {
    const mod = project.trainingModules.at(-1);
    const targetFault =
      activeFaultObj ??
      (configDraftOverrides.length > 0
        ? {
            id: 'DRAFT',
            name: '当前草稿故障',
            category: '临时草稿',
            difficulty: '简单' as const,
            description: '',
            overrides: configDraftOverrides,
            expected: {},
            enabled: true,
            verified: false,
            createdAt: '',
          }
        : undefined);
    return runFourExportChecks(project, mod, targetFault);
  }, [project, activeFaultObj, configDraftOverrides]);

  const upstreamTraceIds = useMemo(() => {
    if (!traceMode || traceMode.kind !== 'up') return { nodeIds: new Set<string>(), edgeIds: new Set<string>() };
    return getUpstreamChain(traceMode.id, project.components, project.connections);
  }, [traceMode, project.components, project.connections]);

  const downstreamTraceIds = useMemo(() => {
    if (!traceMode || traceMode.kind !== 'down') return { nodeIds: new Set<string>(), edgeIds: new Set<string>() };
    return getDownstreamChain(traceMode.id, project.components, project.connections);
  }, [traceMode, project.components, project.connections]);

  useEffect(() => {
    if (!isSimPlaying) return;
    if (sim.waves.length === 0) {
      setIsSimPlaying(false);
      setActiveStepLimit(null);
      return;
    }
    const maxStep = sim.waves[sim.waves.length - 1].step;
    const timer = setInterval(() => {
      setActiveStepLimit((prev) => {
        if (prev === null) return 0;
        if (prev >= maxStep) {
          setIsSimPlaying(false);
          return null;
        }
        return prev + 1;
      });
    }, 850);
    return () => clearInterval(timer);
  }, [isSimPlaying, sim.waves]);

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveProject();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const startResize = (axis: 'left' | 'right' | 'bottom' | 'linked', startClient: number, startVal: number) => {
    const onMove = (ev: MouseEvent) => {
      const delta = axis === 'bottom' ? startClient - ev.clientY : ev.clientX - startClient;
      if (axis === 'left') setLeftWidth(Math.max(180, Math.min(380, startVal + delta)));
      if (axis === 'right') setRightWidth(Math.max(240, Math.min(420, startVal - delta)));
      if (axis === 'bottom') setBottomHeight(Math.max(130, Math.min(480, startVal + delta)));
      if (axis === 'linked') {
        const containerW = Math.max(400, window.innerWidth - (leftCollapsed ? 0 : leftWidth) - (rightCollapsed ? 0 : rightWidth));
        setLinkedSplitPct(Math.max(25, Math.min(75, startVal + (delta / containerW) * 100)));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /* ================= Actions ================= */
  const handleEnterWorkbenchClean = (targetView: ViewMode = 'schematic') => {
    setSurface('workbench');
    setViewMode(targetView);
    setSelectedFaultId('NORMAL');
    setConfigDraftOverrides([]);
    setRuntimeSession(null);
    setActiveStepLimit(null);
    setTraceMode(null);
    setSelectedNodeId(null);
    setRightCollapsed(!rightPinned);
    setBottomCollapsed(true);
    setMainFitNonce((n) => n + 1);
    setLinkedFitNonce((n) => n + 1);
  };

  const handleLaunchFaultFromPortal = (faultId: string) => {
    const f = project.faults.find((x) => x.id === faultId);
    if (!f) return;
    setSurface('workbench');
    setViewMode('schematic');
    setSelectedFaultId(f.id);
    const ovs = f.overrides.map((o) => ({ ...o }));
    setConfigDraftOverrides(ovs);
    setRuntimeSession({
      activeFaultId: f.id,
      initialOverrides: ovs.map((o) => ({ ...o })),
      overrides: ovs.map((o) => ({ ...o })),
      events: [
        {
          time: new Date().toLocaleTimeString('zh-CN'),
          targetId: f.overrides[0]?.targetId ?? 'SESSION',
          action: '门户启动试运行',
          detail: `从门户载入并试运行 ${f.id} ${f.name}`,
        },
      ],
      doorResetNonce: Date.now(),
    });
    const rootId = f.overrides[0]?.targetId ?? null;
    setSelectedNodeId(rootId);
    setRightCollapsed(false);
    setBottomCollapsed(false);
    setBottomTab('changes');
    setMainFitNonce((n) => n + 1);
    addLog('门户直达试运行', `已载入 ${f.id}（${f.name}）并开启独立试运行会话。`, 'runtime', rootId ?? undefined, 'warn');
    pushToast(`正在试运行 ${f.id}：${f.name}`, 'warn');
  };

  const handleSaveProject = () => {
    try {
      const clean: ProjectData = { ...project, schemaVersion: 'tf-studio-2.1' };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      setIsDirty(false);
      addLog('保存正式配置', '已将正式配置（不含试运行临时态）保存至浏览器缓存。', 'config', undefined, 'success');
      pushToast('正式配置已保存', 'success');
    } catch {
      pushToast('缓存保存失败，请导出配置包或工程 JSON。', 'error');
    }
  };

  const handleRestoreTemplate = () => {
    const fresh = createDefaultProject();
    mutateProject(() => fresh, false);
    setSelectedFaultId('NORMAL');
    setConfigDraftOverrides([]);
    setRuntimeSession(null);
    setActiveStepLimit(null);
    setTraceMode(null);
    setSelectedNodeId(null);
    setRightCollapsed(!rightPinned);
    setBottomCollapsed(true);
    setIsDirty(false);
    setMainFitNonce((n) => n + 1);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    addLog('重置标准模板', '已重新载入标准箱变模板并回到干净画布态。', 'config', undefined, 'info');
    pushToast('已重新加载标准箱变模板', 'info');
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, project]);
      setProject(last);
      pushToast('已撤销', 'info');
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, project]);
      setProject(next);
      pushToast('已重做', 'info');
      return prev.slice(0, -1);
    });
  };

  const handleApplyFaultConfig = (targetId: string, ov: FaultOverride | null, enterTrial: boolean) => {
    setActiveStepLimit(null);
    const nextDraft = [
      ...configDraftOverrides.filter((o) => o.targetId !== targetId),
      ...(ov ? [ov] : []),
    ];
    setConfigDraftOverrides(nextDraft);
    setSelectedFaultId(nextDraft.length === 0 ? 'NORMAL' : 'DRAFT');
    setIsDirty(true);

    if (enterTrial) {
      setRuntimeSession({
        activeFaultId: nextDraft.length === 0 ? 'NORMAL' : 'DRAFT',
        initialOverrides: nextDraft.map((o) => ({ ...o })),
        overrides: nextDraft.map((o) => ({ ...o })),
        events: [
          {
            time: new Date().toLocaleTimeString('zh-CN'),
            targetId,
            action: '开始试运行',
            detail: ov ? `载入故障配置 ${targetId}=${ov.value}` : `清除 ${targetId} 故障`,
          },
        ],
        doorResetNonce: Date.now(),
      });
      // Contextually reveal bottom analysis drawer when fault produces changes!
      setBottomCollapsed(false);
      setBottomTab('changes');
      addLog('应用并试运行', `配置态已更新，并开启隔离试运行会话（${nextDraft.map((o) => `${o.targetId}=${o.value}`).join(', ') || 'NORMAL'}）。`, 'runtime', targetId, 'warn');
      pushToast('已开启独立试运行并展开状态分析', 'warn');
    } else {
      addLog('修改故障配置', ov ? `配置草稿设置 ${targetId}=${ov.value}。` : `清除 ${targetId} 故障配置。`, 'config', targetId, 'info');
      pushToast(ov ? `已更新 ${targetId} 配置草稿` : `${targetId} 已恢复正常`, 'info');
    }
  };

  const handleLoadFault = (faultId: string) => {
    setActiveStepLimit(null);
    setIsSimPlaying(false);
    setTraceMode(null);
    setRuntimeSession(null);

    if (faultId === 'NORMAL') {
      setSelectedFaultId('NORMAL');
      setConfigDraftOverrides([]);
      addLog('切换故障', '已切换至 NORMAL 正常运行基线。', 'config', undefined, 'success');
      pushToast('已切换至 NORMAL 正常基线', 'success');
      return;
    }
    const f = project.faults.find((x) => x.id === faultId);
    if (!f) return;
    setSelectedFaultId(f.id);
    setConfigDraftOverrides(f.overrides.map((o) => ({ ...o })));
    const rootId = f.overrides[0]?.targetId ?? null;
    setSelectedNodeId(rootId);
    setRightCollapsed(false);
    setBottomCollapsed(false);
    setBottomTab('changes');
    addLog('载入故障定义', `已加载 ${f.id}（${f.name}）至配置态并展示关联变化。`, 'config', rootId ?? undefined, 'info');
    pushToast(`已载入 ${f.id}：${f.name}`, 'info');
  };

  const handleStartTrial = () => {
    setRuntimeSession({
      activeFaultId: selectedFaultId,
      initialOverrides: configDraftOverrides.map((o) => ({ ...o })),
      overrides: configDraftOverrides.map((o) => ({ ...o })),
      events: [
        {
          time: new Date().toLocaleTimeString('zh-CN'),
          targetId: 'SESSION',
          action: '开始试运行',
          detail: `加载 ${selectedFaultId} 初始故障状态`,
        },
      ],
      doorResetNonce: Date.now(),
    });
    setBottomCollapsed(false);
    if (sim.waves.length > 0) {
      setActiveStepLimit(0);
      setIsSimPlaying(true);
      setBottomTab('propagation');
    } else {
      setBottomTab('changes');
    }
    addLog('开始试运行', `创建独立试运行会话（场景 ${selectedFaultId}），临时操作不会污染配置。`, 'runtime', undefined, 'warn');
    pushToast('已进入试运行态（隔离临时会话）', 'warn');
  };

  const handleRestartFault = () => {
    if (!runtimeSession) {
      handleStartTrial();
      return;
    }
    setActiveStepLimit(null);
    setIsSimPlaying(false);
    setRuntimeSession({
      ...runtimeSession,
      overrides: runtimeSession.initialOverrides.map((o) => ({ ...o })),
      events: [
        {
          time: new Date().toLocaleTimeString('zh-CN'),
          targetId: 'SESSION',
          action: '重新开始',
          detail: '清除全部临时操作，恢复故障初始状态',
        },
      ],
      doorResetNonce: Date.now(),
    });
    addLog('重新开始当前故障', '已清除临时开关/柜门操作，重新加载故障初始状态。', 'runtime', undefined, 'info');
    pushToast('已重新开始当前故障', 'info');
  };

  const handleDiscardRuntime = () => {
    setRuntimeSession(null);
    setIsSimPlaying(false);
    setActiveStepLimit(null);
    addLog('放弃临时运行结果', '已丢弃试运行会话中的临时操作，返回正式配置态。', 'config', undefined, 'info');
    pushToast('已退出试运行，返回配置态', 'success');
  };

  const handleResetNormal = () => {
    setIsSimPlaying(false);
    setActiveStepLimit(null);
    setTraceMode(null);
    if (runtimeSession) {
      setRuntimeSession({
        ...runtimeSession,
        overrides: [],
        events: [
          ...runtimeSession.events,
          { time: new Date().toLocaleTimeString('zh-CN'), targetId: 'SESSION', action: '恢复正常', detail: '仅清除试运行态故障覆写' },
        ],
      });
      addLog('试运行恢复正常', '已清除本次试运行故障覆写（配置态定义保持不变）。', 'runtime', undefined, 'success');
      pushToast('试运行已恢复正常（正式配置未改）', 'success');
    } else {
      setSelectedFaultId('NORMAL');
      setConfigDraftOverrides([]);
      addLog('复位至正常', '已清除配置草稿故障覆写。', 'config', undefined, 'success');
      pushToast('已复位至正常基线', 'success');
    }
  };

  const handleToggleSwitchFrom3D = (id: string) => {
    const curVal = sim.values[id] ?? 0;
    const nextVal: 0 | 1 = curVal > 0 ? 0 : 1;
    const baseOverrides = runtimeSession ? runtimeSession.overrides : configDraftOverrides;
    const nextRuntimeOvs: FaultOverride[] = [
      ...baseOverrides.filter((o) => o.targetId !== id),
      { targetId: id, value: nextVal, faultCode: nextVal === 0 ? 'force0' : 'force1' },
    ];
    setRuntimeSession({
      activeFaultId: runtimeSession?.activeFaultId ?? selectedFaultId,
      initialOverrides: runtimeSession?.initialOverrides ?? configDraftOverrides.map((o) => ({ ...o })),
      overrides: nextRuntimeOvs,
      events: [
        ...(runtimeSession?.events ?? []),
        { time: new Date().toLocaleTimeString('zh-CN'), targetId: id, action: '操作开关', detail: `试运行临时切换 ${id} → ${nextVal}` },
      ],
      doorResetNonce: runtimeSession?.doorResetNonce ?? 0,
    });
    setBottomCollapsed(false);
    setBottomTab('changes');
    addLog('3D临时操作', `试运行中切换 ${id} → ${nextVal}（未修改正式故障配置）。`, 'runtime', id, 'warn');
    pushToast(`试运行临时切换 ${id} → ${nextVal}（不影响正式配置）`, 'info');
  };

  const handleSaveValidationTrace = () => {
    if (!runtimeSession) return;
    const rec = {
      id: `TRACE-${Date.now().toString().slice(-5)}`,
      savedAt: new Date().toLocaleString('zh-CN'),
      faultId: runtimeSession.activeFaultId,
      events: runtimeSession.events,
    };
    mutateProject((prev) => ({
      ...prev,
      validationTraces: [...prev.validationTraces, rec],
    }), false);
    addLog('保存验证轨迹', `独立保存 ${rec.events.length} 条试运行证据轨迹，未修改故障定义。`, 'validation', undefined, 'success');
    pushToast(`已独立保存验证轨迹 (${rec.id})`, 'success');
  };

  const handleStepSim = () => {
    if (sim.waves.length === 0) {
      pushToast('当前无故障传播波次，请先选择故障或注入异常。', 'info');
      return;
    }
    setIsSimPlaying(false);
    setBottomCollapsed(false);
    setBottomTab('propagation');
    setActiveStepLimit((prev) => {
      const maxStep = sim.waves[sim.waves.length - 1].step;
      if (prev === null) return 0;
      return prev >= maxStep ? 0 : prev + 1;
    });
  };

  const handleAutoLayout = () => {
    const def = createDefaultProject();
    const defMap = new Map(def.components.map((c) => [c.id, c.position]));
    mutateProject((prev) => ({
      ...prev,
      components: prev.components.map((c) => ({ ...c, position: defMap.get(c.id) ?? c.position })),
    }));
    setMainFitNonce((n) => n + 1);
    setLinkedFitNonce((n) => n + 1);
    pushToast('已对齐图纸布局（不影响标准连线）', 'info');
  };

  const handleSaveFault = (fault: FaultScenario, openWizardAfter: boolean) => {
    mutateProject((prev) => ({ ...prev, faults: [...prev.faults, fault] }));
    setSelectedFaultId(fault.id);
    setShowSaveFaultModal(false);
    addLog('保存故障配置', `已保存正式故障 ${fault.id}（${fault.name}），根因：${fault.overrides.map((o) => `${o.targetId}=${o.value}`).join(', ')}。`, 'config', fault.overrides[0]?.targetId, 'success');
    pushToast(`已保存故障配置 ${fault.id}`, 'success');
    if (openWizardAfter) setWizardState({ open: true, faultId: fault.id });
  };

  const handleGenerateModule = (mod: TrainingModule, openMode?: TrainingMode) => {
    mutateProject((prev) => ({ ...prev, trainingModules: [...prev.trainingModules, mod] }));
    setWizardState({ open: false });
    addLog('生成培训模块', `已生成「${mod.name}」(v${mod.version}) 并通过四项自检。`, 'validation', undefined, 'success');
    pushToast(`培训模块「${mod.name}」已生成！`, 'success');
    if (openMode) setPreviewState({ modId: mod.id, mode: openMode });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { project: imported, warnings } = await importPackageFile(file);
      mutateProject(() => imported, false);
      setRuntimeSession(null);
      setSelectedFaultId(imported.faults[0]?.id ?? 'NORMAL');
      setConfigDraftOverrides(imported.faults[0]?.overrides.map((o) => ({ ...o })) ?? []);
      setIsDirty(false);
      setSurface('workbench');
      setMainFitNonce((n) => n + 1);
      addLog('导入配置包', `已成功导入 ${file.name}（${imported.faults.length} 故障 / ${imported.trainingModules.length} 模块）。`, 'config', undefined, 'success');
      pushToast(`导入成功：${imported.projectName}`, 'success');
      if (warnings.length > 0) {
        addLog('版本兼容性提示', warnings.join('；'), 'validation', undefined, 'warn');
        pushToast(warnings[0], 'warn');
      }
    } catch (err) {
      pushToast(`导入失败：${err instanceof Error ? err.message : '无效文件'}`, 'error');
      addLog('导入失败', err instanceof Error ? err.message : '无效文件', 'validation', undefined, 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleRunChecksNow = () => {
    if (surface !== 'workbench') setSurface('workbench');
    setBottomCollapsed(false);
    setBottomTab('checks');
    const fails = fourChecks.filter((c) => c.status !== 'pass').length;
    pushToast(fails === 0 ? '四项独立自检全部通过！' : `存在 ${fails} 项未通过或尚未验证，请查看配置检查`, fails === 0 ? 'success' : 'warn');
  };

  const openBottomAt = (tab: BottomTab) => {
    setBottomTab(tab);
    setBottomCollapsed(false);
  };

  const previewModule = previewState ? project.trainingModules.find((m) => m.id === previewState.modId) : undefined;
  const errorCount = sim.issues.filter((i) => i.level === 'error').length + fourChecks.filter((c) => c.status === 'fail').length;
  const passCheckCount = fourChecks.filter((c) => c.status === 'pass').length;
  const nextFaultId = `F${String(project.faults.length + 1).padStart(2, '0')}`;

  return (
    <div className="studio-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,.json,application/zip,application/json"
        style={{ display: 'none' }}
        onChange={handleImportFile}
      />

      <MenuBar
        surface={surface}
        projectName={project.projectName}
        rigRevision={project.rigRevision}
        activeScenarioLabel={selectedFaultId}
        workMode={workMode}
        isDirty={isDirty}
        viewMode={viewMode}
        displayOptions={displayOptions}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onChangeSurface={handleChangeSurface}
        onRestoreTemplate={handleRestoreTemplate}
        onImportPack={() => fileInputRef.current?.click()}
        onSaveProject={handleSaveProject}
        onExportJSON={() => {
          downloadProjectConfigJSON(project);
          pushToast('已导出工程配置 JSON', 'success');
        }}
        onExportPack={() => setShowExportModal(true)}
        onExportSVG={() => {
          exportSchematicSVG(project, sim, selectedFaultId);
          pushToast('已导出电气线路图 SVG', 'success');
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAutoLayout={handleAutoLayout}
        onSetViewMode={(m) => {
          setViewMode(m);
          if (m === 'logic') setRightCollapsed(false);
        }}
        onToggleDisplay={(k) => setDisplayOptions((prev) => ({ ...prev, [k]: !prev[k] }))}
        onRunSim={handleStartTrial}
        onPauseSim={() => setIsSimPlaying(false)}
        onStepSim={handleStepSim}
        onRestartFault={handleRestartFault}
        onResetNormal={handleResetNormal}
        onOpenSaveFault={() => setShowSaveFaultModal(true)}
        onOpenCompare={() => setShowCompareModal(true)}
        onOpenWizard={() => setWizardState({ open: true, faultId: selectedFaultId })}
        onOpenPreview={(m) => {
          const target = project.trainingModules.find((x) => x.modes.includes(m)) ?? project.trainingModules[0];
          if (target) setPreviewState({ modId: target.id, mode: m });
        }}
        onOpenChecks={handleRunChecksNow}
        onOpenHelp={() => setShowHelpModal(true)}
      />

      {surface === 'portal' ? (
        <PortalHome
          project={project}
          defaultOpenPortal={defaultOpenPortal}
          onToggleDefaultPortal={handleToggleDefaultPortal}
          onEnterWorkbenchClean={handleEnterWorkbenchClean}
          onLaunchFaultTrial={handleLaunchFaultFromPortal}
          onConvertFaultToModule={(fid) => {
            handleLoadFault(fid);
            setWizardState({ open: true, faultId: fid });
          }}
          onOpenModulePreview={(modId, mode) => setPreviewState({ modId, mode })}
          onOpenImport={() => fileInputRef.current?.click()}
          onOpenExportPack={() => setShowExportModal(true)}
        />
      ) : (
        <>
          <Toolbar
            workMode={workMode}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            isSimPlaying={isSimPlaying}
            activeFaultId={selectedFaultId}
            faults={project.faults}
            onImportPack={() => fileInputRef.current?.click()}
            onSave={handleSaveProject}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onRunTrial={handleStartTrial}
            onPause={() => setIsSimPlaying(false)}
            onStep={handleStepSim}
            onRestartFault={handleRestartFault}
            onResetNormal={handleResetNormal}
            onDiscardRuntime={handleDiscardRuntime}
            onSelectFault={handleLoadFault}
            onCompare={() => setShowCompareModal(true)}
            onOpenWizard={() => setWizardState({ open: true, faultId: selectedFaultId })}
            onOpenPreview={() => {
              const target = project.trainingModules.at(-1) ?? project.trainingModules[0];
              if (target) setPreviewState({ modId: target.id, mode: target.modes[0] ?? 'learning' });
            }}
            onRunChecks={handleRunChecksNow}
            onExportPack={() => setShowExportModal(true)}
          />

          {/* Runtime Isolation Banner when active */}
          {runtimeSession && (
            <div
              style={{
                background: '#fef5e6',
                borderBottom: '1px solid #f5cf8d',
                color: '#874f00',
                padding: '4px 12px',
                fontSize: 11.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexShrink: 0,
              }}
            >
              <span>
                <strong>试运行中（独立临时会话）</strong>：开关操作、柜门开合与测量仅作用于临时态，不会修改正式故障定义（事件数：{runtimeSession.events.length}）。
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="cs-btn sm" style={{ height: 22 }} onClick={handleSaveValidationTrace}>
                  <Save size={11} />
                  <span>保存验证轨迹</span>
                </button>
                <button type="button" className="cs-btn sm" style={{ height: 22 }} onClick={handleRestartFault}>
                  <RefreshCcw size={11} />
                  <span>重开当前故障</span>
                </button>
                <button type="button" className="cs-btn sm danger" style={{ height: 22 }} onClick={handleDiscardRuntime}>
                  <XCircle size={11} />
                  <span>退出试运行</span>
                </button>
              </div>
            </div>
          )}

          {/* Workspace Body */}
          <div className="cs-body">
            {!canvasFullscreen && !leftCollapsed && (
              <>
                <LeftSidebar
                  width={leftWidth}
                  projectName={project.projectName}
                  components={project.components}
                  faults={project.faults}
                  trainingModules={project.trainingModules}
                  selectedId={selectedNodeId}
                  activeFaultId={selectedFaultId}
                  sim={sim}
                  onCollapse={() => setLeftCollapsed(true)}
                  onSelectComponent={(id) => {
                    handleSelectNode(id);
                    setTraceMode(null);
                  }}
                  onFocus3D={(id) => {
                    handleSelectNode(id);
                    setFocus3DRequest({ id, nonce: Date.now() });
                    if (viewMode === 'schematic' || viewMode === 'logic') setViewMode('linked');
                  }}
                  onLoadFault={handleLoadFault}
                  onOpenModule={(modId, mode) => setPreviewState({ modId, mode })}
                  onContextMenuNode={(e, nodeId) => {
                    e.preventDefault();
                    handleSelectNode(nodeId);
                    setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
                  }}
                />
                <div className="cs-resizer-x" onMouseDown={(e) => startResize('left', e.clientX, leftWidth)} />
              </>
            )}

            <div className="cs-center-column">
              <main className="cs-viewport">
                <div className="cs-view-tabs">
                  <div className="cs-view-tab-list">
                    {leftCollapsed && !canvasFullscreen && (
                      <button type="button" className="cs-icon-btn" style={{ margin: 'auto 4px' }} title="展开左侧工程导航" onClick={() => setLeftCollapsed(false)}>
                        <PanelLeftOpen size={14} />
                      </button>
                    )}
                    {(
                      [
                        ['schematic', '电气线路图', <Zap key="s" size={13} />],
                        ['logic', '逻辑关系图', <GitBranch key="l" size={13} />],
                        ['3d', '3D 场景', <Box key="3" size={13} />],
                        ['linked', '联动视图', <Columns2 key="k" size={13} />],
                      ] as [ViewMode, string, React.ReactNode][]
                    ).map(([m, label, icon]) => (
                      <button
                        key={m}
                        type="button"
                        className={`cs-view-tab ${viewMode === m ? 'active' : ''}`}
                        onClick={() => {
                          setViewMode(m);
                          if (m === 'logic') setRightCollapsed(false);
                        }}
                      >
                        {icon}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {traceMode && (
                      <button type="button" className="cs-btn sm" style={{ height: 22, fontSize: 11 }} onClick={() => setTraceMode(null)}>
                        清除{traceMode.kind === 'up' ? '上游' : '下游'}追踪
                      </button>
                    )}
                    {rightCollapsed && !canvasFullscreen && (
                      <button
                        type="button"
                        className="cs-btn sm"
                        style={{ height: 22, fontSize: 11 }}
                        title="展开右侧组件属性面板"
                        onClick={() => setRightCollapsed(false)}
                      >
                        <PanelRightOpen size={12} />
                        <span>属性栏</span>
                      </button>
                    )}
                    <button type="button" className="cs-icon-btn" title={canvasFullscreen ? '退出全屏' : '画布全屏'} onClick={() => setCanvasFullscreen(!canvasFullscreen)}>
                      {canvasFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    </button>
                  </div>
                </div>

                <div className="cs-canvas-host">
                  {viewMode === 'schematic' && (
                    <SchematicCanvas
                      fitNonce={mainFitNonce}
                      components={project.components}
                      connections={project.connections}
                      sim={sim}
                      selectedId={selectedNodeId}
                      displayOptions={displayOptions}
                      zoom={zoom}
                      pan={pan}
                      upstreamTraceIds={upstreamTraceIds}
                      downstreamTraceIds={downstreamTraceIds}
                      activeStepLimit={activeStepLimit}
                      onChangeZoomPan={(z, p) => { setZoom(z); setPan(p); }}
                      onSelectNode={handleSelectNode}
                      onMoveNode={(id, pos) => {
                        if (!dragSnapshotRef.current) dragSnapshotRef.current = project;
                        setProject((prev) => ({
                          ...prev,
                          components: prev.components.map((c) => (c.id === id ? { ...c, position: pos } : c)),
                        }));
                      }}
                      onCommitMove={() => {
                        if (dragSnapshotRef.current) {
                          setUndoStack((u) => [...u.slice(-29), dragSnapshotRef.current!]);
                          dragSnapshotRef.current = null;
                          setIsDirty(true);
                        }
                        addLog('调整图纸布局', '移动节点显示位置（未改动真实电气连线）。', 'config', selectedNodeId ?? undefined, 'info');
                      }}
                      onContextMenuNode={(e, nodeId) => {
                        handleSelectNode(nodeId);
                        setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
                      }}
                      onToggleDisplay={(k) => setDisplayOptions((prev) => ({ ...prev, [k]: !prev[k] }))}
                      onFitAll={() => setMainFitNonce((n) => n + 1)}
                    />
                  )}

                  {viewMode === 'logic' && (
                    <LogicGraphCanvas
                      components={project.components}
                      rules={project.rules}
                      sim={sim}
                      onSelectNode={(id) => handleSelectNode(id)}
                    />
                  )}

                  {viewMode === '3d' && (
                    <Substation3D
                      components={project.components}
                      sim={sim}
                      selectedId={selectedNodeId}
                      focusRequest={focus3DRequest}
                      activeTool={activeTool}
                      wearingGloves={wearingGloves}
                      doorResetNonce={runtimeSession?.doorResetNonce}
                      runtimeBannerText={workMode === 'runtime' ? '试运行临时操作中' : undefined}
                      onChangeTool={setActiveTool}
                      onToggleGloves={setWearingGloves}
                      onSelectComponent={(id) => handleSelectNode(id)}
                      onToggleSwitch={handleToggleSwitchFrom3D}
                      onRecordEvent={(tId, _tLabel, action, detail) => {
                        if (runtimeSession) {
                          setRuntimeSession((prev) =>
                            prev ? { ...prev, events: [...prev.events, { time: new Date().toLocaleTimeString('zh-CN'), targetId: tId, action, detail }] } : null
                          );
                        }
                        addLog(action, detail, workMode === 'runtime' ? 'runtime' : 'config', tId, 'info');
                      }}
                    />
                  )}

                  {viewMode === 'linked' && (
                    <div className="cs-linked-wrapper">
                      <div className="cs-linked-bar">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <strong style={{ fontSize: 12 }}>联动视图 · {selectedFaultId}</strong>
                          <button type="button" className="cs-btn sm" onClick={handleStartTrial}><Play size={11} /> 试运行</button>
                          <button type="button" className="cs-btn sm" onClick={handleStepSim}><StepForward size={11} /> 单步</button>
                          <button type="button" className="cs-btn sm" onClick={handleRestartFault}><RefreshCcw size={11} /> 重开故障</button>
                          <button type="button" className="cs-btn sm" onClick={() => setShowCompareModal(true)}>对比</button>
                        </div>
                        <button type="button" className="cs-btn sm" onClick={() => setShowSaveFaultModal(true)}>
                          <Save size={11} /> 保存故障
                        </button>
                      </div>

                      <div className="cs-linked-panes">
                        <div style={{ width: `${linkedSplitPct}%`, minWidth: 180, height: '100%' }}>
                          <SchematicCanvas
                            compact
                            fitNonce={linkedFitNonce}
                            components={project.components}
                            connections={project.connections}
                            sim={sim}
                            selectedId={selectedNodeId}
                            displayOptions={{ ...displayOptions, showBaseline: false, showDiff: false }}
                            zoom={linkedZoom}
                            pan={linkedPan}
                            upstreamTraceIds={upstreamTraceIds}
                            downstreamTraceIds={downstreamTraceIds}
                            activeStepLimit={activeStepLimit}
                            onChangeZoomPan={(z, p) => { setLinkedZoom(z); setLinkedPan(p); }}
                            onSelectNode={(id) => {
                              handleSelectNode(id);
                              if (id) setFocus3DRequest({ id, nonce: Date.now() });
                            }}
                            onMoveNode={(id, pos) => {
                              setProject((prev) => ({
                                ...prev,
                                components: prev.components.map((c) => (c.id === id ? { ...c, position: pos } : c)),
                              }));
                            }}
                            onCommitMove={() => setIsDirty(true)}
                            onContextMenuNode={(e, nodeId) => {
                              handleSelectNode(nodeId);
                              setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
                            }}
                            onToggleDisplay={(k) => setDisplayOptions((prev) => ({ ...prev, [k]: !prev[k] }))}
                            onFitAll={() => setLinkedFitNonce((n) => n + 1)}
                          />
                        </div>
                        <div className="cs-resizer-x" onMouseDown={(e) => startResize('linked', e.clientX, linkedSplitPct)} />
                        <div style={{ flex: 1, minWidth: 180, height: '100%' }}>
                          <Substation3D
                            compact
                            components={project.components}
                            sim={sim}
                            selectedId={selectedNodeId}
                            focusRequest={focus3DRequest}
                            activeTool={activeTool}
                            wearingGloves={wearingGloves}
                            doorResetNonce={runtimeSession?.doorResetNonce}
                            runtimeBannerText={workMode === 'runtime' ? '试运行中' : undefined}
                            onChangeTool={setActiveTool}
                            onToggleGloves={setWearingGloves}
                            onSelectComponent={(id) => handleSelectNode(id)}
                            onToggleSwitch={handleToggleSwitchFrom3D}
                            onRecordEvent={(tId, _tLabel, action, detail) => {
                              if (runtimeSession) {
                                setRuntimeSession((prev) =>
                                  prev ? { ...prev, events: [...prev.events, { time: new Date().toLocaleTimeString('zh-CN'), targetId: tId, action, detail }] } : null
                                );
                              }
                              addLog(action, detail, workMode === 'runtime' ? 'runtime' : 'config', tId, 'info');
                            }}
                          />
                        </div>
                      </div>

                      <div className="cs-linked-footer">
                        <div style={{ display: 'flex', gap: 12 }}>
                          <span>根因：<strong className="mono" style={{ color: sim.rootFaultIds.size > 0 ? 'var(--cs-fault)' : '#0e7251' }}>{sim.rootFaultIds.size > 0 ? Array.from(sim.rootFaultIds).join(', ') : '无'}</strong></span>
                          <span>直接影响：<strong>{sim.directAffectedIds.size}</strong></span>
                          <span>间接影响：<strong>{sim.indirectAffectedIds.size}</strong></span>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="cs-btn sm" onClick={() => setShowCompareModal(true)}>正常对比</button>
                          <button type="button" className="cs-btn sm primary" onClick={() => setWizardState({ open: true, faultId: selectedFaultId })}>转为培训模块</button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </main>

              {/* Progressive Bottom Analysis Drawer vs. Compact 32px Docked Summary Bar */}
              {!canvasFullscreen && (
                bottomCollapsed ? (
                  <div className="cs-bottom-summary-bar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="cs-btn sm"
                        style={{ height: 22, padding: '0 8px' }}
                        onClick={() => setBottomCollapsed(false)}
                      >
                        <ChevronUp size={12} />
                        <span>展开分析台</span>
                      </button>
                      <span style={{ color: 'var(--cs-text-muted)' }}>
                        {sim.diffs.length === 0
                          ? `当前基线正常（${project.components.length} 组件无异常变化）`
                          : `检测到 ${sim.diffs.length} 项状态变化（根因 ${sim.rootFaultIds.size} · 直接影响 ${sim.directAffectedIds.size} · 间接影响 ${sim.indirectAffectedIds.size}）`}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button type="button" className="cs-filter-chip" onClick={() => openBottomAt('changes')}>
                        <Activity size={11} />
                        <span>状态变化 ({sim.diffs.length})</span>
                      </button>
                      <button type="button" className="cs-filter-chip" onClick={() => openBottomAt('propagation')}>
                        <GitBranch size={11} />
                        <span>传播路径 ({sim.waves.length})</span>
                      </button>
                      <button type="button" className="cs-filter-chip" onClick={() => openBottomAt('metrics')}>
                        <Gauge size={11} />
                        <span>电气量</span>
                      </button>
                      <button type="button" className="cs-filter-chip" onClick={() => openBottomAt('checks')}>
                        <CheckCircle2 size={11} />
                        <span>自检 ({passCheckCount}/4)</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="cs-resizer-y" onMouseDown={(e) => startResize('bottom', e.clientY, bottomHeight)} />
                    <BottomPanel
                      height={bottomHeight}
                      maximized={bottomMax}
                      activeTab={bottomTab}
                      components={project.components}
                      rules={project.rules}
                      logs={logs}
                      sim={sim}
                      fourChecks={fourChecks}
                      activeStepLimit={activeStepLimit}
                      onChangeTab={setBottomTab}
                      onToggleMaximize={() => setBottomMax(!bottomMax)}
                      onCollapse={() => setBottomCollapsed(true)}
                      onSelectComponent={(id) => {
                        handleSelectNode(id);
                        setFocus3DRequest({ id, nonce: Date.now() });
                      }}
                      onSelectStep={(st) => {
                        setIsSimPlaying(false);
                        setActiveStepLimit(st);
                      }}
                      onRunChecksNow={handleRunChecksNow}
                    />
                  </>
                )
              )}
            </div>

            {!canvasFullscreen && !rightCollapsed && (
              <>
                <div className="cs-resizer-x" onMouseDown={(e) => startResize('right', e.clientX, rightWidth)} />
                <InspectorPanel
                  width={rightWidth}
                  pinned={rightPinned}
                  viewMode={viewMode}
                  workMode={workMode}
                  components={project.components}
                  connections={project.connections}
                  rules={project.rules}
                  selectedNodeId={selectedNodeId}
                  configDraftOverrides={configDraftOverrides}
                  runtimeOverrides={runtimeSession?.overrides ?? []}
                  sim={sim}
                  onTogglePin={() => setRightPinned((p) => !p)}
                  onCollapse={() => setRightCollapsed(true)}
                  onSelectNode={handleSelectNode}
                  onApplyFaultConfig={handleApplyFaultConfig}
                  onRestartFault={handleRestartFault}
                  onResetNormal={handleResetNormal}
                  onDiscardRuntime={handleDiscardRuntime}
                  onOpenSaveFault={() => setShowSaveFaultModal(true)}
                  onTraceUpstream={(id) => setTraceMode({ kind: 'up', id })}
                  onTraceDownstream={(id) => setTraceMode({ kind: 'down', id })}
                  onFocus3D={(id) => {
                    handleSelectNode(id);
                    setFocus3DRequest({ id, nonce: Date.now() });
                    if (viewMode === 'schematic' || viewMode === 'logic') setViewMode('linked');
                  }}
                />
              </>
            )}
          </div>

          <StatusBar
            workMode={workMode}
            activeScenarioLabel={selectedFaultId}
            hasCycle={sim.hasCycle}
            affectedCount={sim.affectedIds.size}
            errorCount={errorCount}
            canSaveFault={configDraftOverrides.length > 0}
            onOpenChecks={handleRunChecksNow}
            onSaveFault={() => setShowSaveFaultModal(true)}
            onOpenWizard={() => setWizardState({ open: true, faultId: selectedFaultId })}
          />
        </>
      )}

      {contextMenu && (
        <div
          className="cs-context-menu"
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 190), top: Math.min(contextMenu.y, window.innerHeight - 210) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button type="button" className="cs-dropdown-item" onClick={() => { handleSelectNode(contextMenu.nodeId); setContextMenu(null); }}>
            查看属性 ({contextMenu.nodeId})
          </button>
          <button type="button" className="cs-dropdown-item" onClick={() => { setTraceMode({ kind: 'up', id: contextMenu.nodeId }); setContextMenu(null); }}>
            追踪上游来源
          </button>
          <button type="button" className="cs-dropdown-item" onClick={() => { setTraceMode({ kind: 'down', id: contextMenu.nodeId }); setContextMenu(null); }}>
            查看下游影响范围
          </button>
          <button type="button" className="cs-dropdown-item" onClick={() => { handleSelectNode(contextMenu.nodeId); setFocus3DRequest({ id: contextMenu.nodeId, nonce: Date.now() }); setViewMode('linked'); setContextMenu(null); }}>
            定位三维对象
          </button>
          {activeFaultObj && (
            <>
              <div className="cs-dropdown-sep" />
              <button type="button" className="cs-dropdown-item" onClick={() => { exportFaultJSON(activeFaultObj); setContextMenu(null); }}>
                导出当前故障 JSON
              </button>
            </>
          )}
        </div>
      )}

      {showSaveFaultModal && (
        <SaveFaultModal
          draftOverrides={configDraftOverrides}
          sim={solveProject(project, configDraftOverrides)}
          suggestedId={nextFaultId}
          onClose={() => setShowSaveFaultModal(false)}
          onSave={handleSaveFault}
        />
      )}

      {showCompareModal && (
        <FaultCompareModal
          project={project}
          onClose={() => setShowCompareModal(false)}
          onLoadFaultOverrides={(label, ovs) => {
            setSurface('workbench');
            setRuntimeSession(null);
            setConfigDraftOverrides(ovs.map((o) => ({ ...o })));
            setSelectedFaultId(ovs.length === 0 ? 'NORMAL' : 'DRAFT');
            setIsDirty(ovs.length > 0);
            if (ovs.length > 0) {
              setBottomCollapsed(false);
              setBottomTab('changes');
            }
            addLog('对比载入', `已载入对比场景至配置草稿：${label}`, 'config', undefined, 'info');
            pushToast(`已载入：${label}`, 'info');
          }}
        />
      )}

      {showExportModal && (
        <ExportPackModal
          project={project}
          onClose={() => setShowExportModal(false)}
          onExported={(filename, count) => {
            addLog('导出配置包', `已导出 ${filename}（含 ${count} 文件与 SHA-256 摘要，已剔除临时运行态）。`, 'validation', undefined, 'success');
            pushToast(`已导出 ${filename}`, 'success');
          }}
        />
      )}

      {showHelpModal && <HelpModal onClose={() => setShowHelpModal(false)} />}

      {wizardState.open && (
        <ModuleWizardModal
          project={project}
          initialFaultId={wizardState.faultId}
          onClose={() => setWizardState({ open: false })}
          onGenerate={handleGenerateModule}
        />
      )}

      {previewModule && previewState && (
        <ModulePreviewModal
          project={project}
          module={previewModule}
          initialMode={previewState.mode}
          onClose={() => setPreviewState(null)}
        />
      )}

      <div className="cs-toast-host">
        {toasts.map((t) => (
          <div key={t.id} className={`cs-toast ${t.level}`}><span>{t.text}</span></div>
        ))}
      </div>
    </div>
  );
}
