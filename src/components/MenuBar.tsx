import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Box,
  CheckSquare,
  ClipboardCheck,
  Columns2,
  Download,
  FolderOpen,
  GitBranch,
  GraduationCap,
  HelpCircle,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Layers,
  Pause,
  Play,
  Redo2,
  RefreshCcw,
  RotateCcw,
  Save,
  Sliders,
  StepForward,
  Undo2,
  Upload,
  Zap,
} from 'lucide-react';
import type { SchematicDisplayOptions, ViewMode, WorkMode, WorkspaceSurface } from '../types/studio';

interface MenuItemDef {
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  checked?: boolean;
  disabled?: boolean;
  sep?: boolean;
  onClick?: () => void;
}

interface MenuBarProps {
  surface: WorkspaceSurface;
  projectName: string;
  rigRevision: string;
  activeScenarioLabel: string;
  workMode: WorkMode;
  isDirty: boolean;
  viewMode: ViewMode;
  displayOptions: SchematicDisplayOptions;
  canUndo: boolean;
  canRedo: boolean;
  onChangeSurface: (surface: WorkspaceSurface) => void;
  onRestoreTemplate: () => void;
  onImportPack: () => void;
  onSaveProject: () => void;
  onExportJSON: () => void;
  onExportPack: () => void;
  onExportSVG: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoLayout: () => void;
  onSetViewMode: (mode: ViewMode) => void;
  onToggleDisplay: (key: keyof SchematicDisplayOptions) => void;
  onRunSim: () => void;
  onPauseSim: () => void;
  onStepSim: () => void;
  onRestartFault: () => void;
  onResetNormal: () => void;
  onOpenSaveFault: () => void;
  onOpenCompare: () => void;
  onOpenWizard: () => void;
  onOpenPreview: (mode: 'learning' | 'practice' | 'assessment') => void;
  onOpenChecks: () => void;
  onOpenHelp: () => void;
}

export function MenuBar(props: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, []);

  const switchToWorkbenchAndRun = (fn: () => void) => {
    if (props.surface !== 'workbench') props.onChangeSurface('workbench');
    fn();
  };

  const menus: { id: string; label: string; items: MenuItemDef[] }[] = [
    {
      id: 'project',
      label: '工程',
      items: [
        { label: '返回门户首页', icon: <Home size={13} />, onClick: () => props.onChangeSurface('portal') },
        { label: '打开标准箱变模板', icon: <RefreshCcw size={13} />, onClick: () => switchToWorkbenchAndRun(props.onRestoreTemplate) },
        { label: '导入配置包 / JSON...', shortcut: 'Ctrl+O', icon: <Upload size={13} />, onClick: props.onImportPack },
        { label: '保存正式配置', shortcut: 'Ctrl+S', icon: <Save size={13} />, onClick: props.onSaveProject },
        { sep: true, label: '' },
        { label: '导出配置包 (ModulePack ZIP)...', icon: <Download size={13} />, onClick: props.onExportPack },
        { label: '导出工程配置 JSON', icon: <FolderOpen size={13} />, onClick: props.onExportJSON },
        { label: '导出当前线路图 SVG', icon: <Download size={13} />, onClick: props.onExportSVG },
      ],
    },
    {
      id: 'edit',
      label: '编辑',
      items: [
        { label: '撤销布局/配置', shortcut: 'Ctrl+Z', icon: <Undo2 size={13} />, disabled: !props.canUndo, onClick: props.onUndo },
        { label: '重做', shortcut: 'Ctrl+Y', icon: <Redo2 size={13} />, disabled: !props.canRedo, onClick: props.onRedo },
        { sep: true, label: '' },
        { label: '自动对齐图纸布局（不影响连线）', icon: <LayoutGrid size={13} />, onClick: () => switchToWorkbenchAndRun(props.onAutoLayout) },
      ],
    },
    {
      id: 'view',
      label: '视图',
      items: [
        { label: '电气线路图', checked: props.surface === 'workbench' && props.viewMode === 'schematic', icon: <Zap size={13} />, onClick: () => switchToWorkbenchAndRun(() => props.onSetViewMode('schematic')) },
        { label: '逻辑关系图（只读）', checked: props.surface === 'workbench' && props.viewMode === 'logic', icon: <GitBranch size={13} />, onClick: () => switchToWorkbenchAndRun(() => props.onSetViewMode('logic')) },
        { label: '3D 预览场景', checked: props.surface === 'workbench' && props.viewMode === '3d', icon: <Box size={13} />, onClick: () => switchToWorkbenchAndRun(() => props.onSetViewMode('3d')) },
        { label: '联动视图', checked: props.surface === 'workbench' && props.viewMode === 'linked', icon: <Columns2 size={13} />, onClick: () => switchToWorkbenchAndRun(() => props.onSetViewMode('linked')) },
        { sep: true, label: '' },
        { label: '显示设备编号', checked: props.displayOptions.showIds, icon: props.displayOptions.showIds ? <CheckSquare size={13} /> : undefined, onClick: () => props.onToggleDisplay('showIds') },
        { label: '显示实时状态', checked: props.displayOptions.showStates, icon: props.displayOptions.showStates ? <CheckSquare size={13} /> : undefined, onClick: () => props.onToggleDisplay('showStates') },
        { label: '仅显示受影响线路', checked: props.displayOptions.onlyAffectedPath, icon: props.displayOptions.onlyAffectedPath ? <CheckSquare size={13} /> : undefined, onClick: () => props.onToggleDisplay('onlyAffectedPath') },
      ],
    },
    {
      id: 'sim',
      label: '仿真',
      items: [
        { label: '应用并试运行', icon: <Play size={13} />, onClick: () => switchToWorkbenchAndRun(props.onRunSim) },
        { label: '暂停传播演示', icon: <Pause size={13} />, onClick: props.onPauseSim },
        { label: '单步查看传播', icon: <StepForward size={13} />, onClick: () => switchToWorkbenchAndRun(props.onStepSim) },
        { label: '重新开始当前故障', icon: <RefreshCcw size={13} />, onClick: () => switchToWorkbenchAndRun(props.onRestartFault) },
        { label: '恢复正常状态', icon: <RotateCcw size={13} />, onClick: () => switchToWorkbenchAndRun(props.onResetNormal) },
        { sep: true, label: '' },
        { label: '保存故障配置...', icon: <Activity size={13} />, onClick: props.onOpenSaveFault },
        { label: '正常与故障对比...', icon: <Columns2 size={13} />, onClick: props.onOpenCompare },
      ],
    },
    {
      id: 'module',
      label: '培训模块',
      items: [
        { label: '转为培训模块（六步向导）...', icon: <GraduationCap size={13} />, onClick: props.onOpenWizard },
        { sep: true, label: '' },
        { label: '学习模式预览', icon: <Layers size={13} />, onClick: () => props.onOpenPreview('learning') },
        { label: '练习模式预览', icon: <Sliders size={13} />, onClick: () => props.onOpenPreview('practice') },
        { label: '考核模式预览', icon: <ClipboardCheck size={13} />, onClick: () => props.onOpenPreview('assessment') },
        { sep: true, label: '' },
        { label: '运行导出前四项自检', icon: <ClipboardCheck size={13} />, onClick: () => switchToWorkbenchAndRun(props.onOpenChecks) },
        { label: '导出标准配置包 (ZIP)...', icon: <Download size={13} />, onClick: props.onExportPack },
      ],
    },
    {
      id: 'help',
      label: '帮助',
      items: [
        { label: '权限边界与动线说明', icon: <HelpCircle size={13} />, onClick: props.onOpenHelp },
      ],
    },
  ];

  return (
    <header className="cs-menubar" ref={barRef}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <div className="cs-brand">
          <div className="cs-brand-mark" aria-hidden="true">
            <Zap size={13} strokeWidth={2.2} />
          </div>
          <span className="cs-brand-title">TFramework Studio</span>
          <span style={{ fontSize: 10.5, color: '#9ab3cc', fontFamily: 'var(--cs-font-mono)' }}>V2.1</span>
        </div>

        {/* TIA Portal-style Dual Surface Switcher */}
        <div className="cs-surface-switch" role="tablist" aria-label="主界面模式切换">
          <button
            type="button"
            role="tab"
            aria-selected={props.surface === 'portal'}
            className={`cs-surface-btn ${props.surface === 'portal' ? 'active' : ''}`}
            onClick={() => props.onChangeSurface('portal')}
          >
            <Home size={12} />
            <span>门户首页</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={props.surface === 'workbench'}
            className={`cs-surface-btn ${props.surface === 'workbench' ? 'active' : ''}`}
            onClick={() => props.onChangeSurface('workbench')}
          >
            <LayoutDashboard size={12} />
            <span>配置工作台</span>
          </button>
        </div>

        <nav className="cs-menu-items" aria-label="主菜单">
          {menus.map((m) => (
            <div key={m.id} className="cs-menu-wrapper">
              <button
                type="button"
                className={`cs-menu-trigger ${openMenu === m.id ? 'active' : ''}`}
                onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}
                onMouseEnter={() => {
                  if (openMenu) setOpenMenu(m.id);
                }}
              >
                {m.label}
              </button>
              {openMenu === m.id && (
                <div className="cs-dropdown" role="menu">
                  {m.items.map((item, idx) =>
                    item.sep ? (
                      <div key={idx} className="cs-dropdown-sep" />
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        className="cs-dropdown-item"
                        disabled={item.disabled}
                        onClick={() => {
                          setOpenMenu(null);
                          item.onClick?.();
                        }}
                      >
                        <span className="cs-item-left">
                          <span style={{ width: 14, display: 'inline-flex', justifyContent: 'center', color: item.checked ? 'var(--cs-primary)' : 'inherit' }}>
                            {item.icon}
                          </span>
                          <span>{item.label}</span>
                        </span>
                        {item.shortcut && <span className="cs-dropdown-hint">{item.shortcut}</span>}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          ))}
        </nav>
      </div>

      <div className="cs-menubar-right">
        {props.surface === 'workbench' && (
          <div
            className="cs-project-chip"
            style={{
              background: props.workMode === 'runtime' ? 'rgba(234,148,12,0.34)' : 'rgba(23,105,210,0.34)',
              borderColor: props.workMode === 'runtime' ? 'rgba(251,191,36,0.55)' : 'rgba(147,197,253,0.45)',
              fontWeight: 600,
            }}
          >
            <span>{props.workMode === 'runtime' ? '试运行中（独立会话）' : '配置中'}</span>
          </div>
        )}
        {props.isDirty && (
          <div
            className="cs-project-chip"
            style={{
              background: 'rgba(220,65,65,0.36)',
              borderColor: 'rgba(248,155,155,0.55)',
              color: '#fee2e2',
              fontWeight: 600,
            }}
          >
            已修改，未保存
          </div>
        )}
        <div className="cs-project-chip" title="标准箱变模板版本">
          <span>{props.projectName}</span>
          <span className="mono" style={{ opacity: 0.72 }}>v{props.rigRevision}</span>
        </div>
      </div>
    </header>
  );
}
