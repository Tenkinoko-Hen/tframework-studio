import {
  ClipboardCheck,
  Columns2,
  Eye,
  GraduationCap,
  Package,
  Pause,
  Play,
  Redo2,
  RefreshCcw,
  RotateCcw,
  Save,
  StepForward,
  Undo2,
  Upload,
  XCircle,
} from 'lucide-react';
import type { FaultScenario, WorkMode } from '../types/studio';

interface ToolbarProps {
  workMode: WorkMode;
  canUndo: boolean;
  canRedo: boolean;
  isSimPlaying: boolean;
  activeFaultId: string;
  faults: FaultScenario[];
  onImportPack: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRunTrial: () => void;
  onPause: () => void;
  onStep: () => void;
  onRestartFault: () => void;
  onResetNormal: () => void;
  onDiscardRuntime: () => void;
  onSelectFault: (faultId: string) => void;
  onCompare: () => void;
  onOpenWizard: () => void;
  onOpenPreview: () => void;
  onRunChecks: () => void;
  onExportPack: () => void;
}

export function Toolbar(props: ToolbarProps) {
  return (
    <div className="cs-toolbar" role="toolbar" aria-label="四步主流程引导栏">
      {/* Compact File & History Icons */}
      <div className="cs-tb-group">
        <button type="button" className="cs-icon-btn" onClick={props.onImportPack} title="导入配置包 (.zip / .json) · Ctrl+O">
          <Upload size={14} />
        </button>
        <button type="button" className="cs-icon-btn" onClick={props.onSave} title="保存正式配置 · Ctrl+S">
          <Save size={14} />
        </button>
        <button type="button" className="cs-icon-btn" onClick={props.onUndo} disabled={!props.canUndo} title="撤销 · Ctrl+Z">
          <Undo2 size={14} />
        </button>
        <button type="button" className="cs-icon-btn" onClick={props.onRedo} disabled={!props.canRedo} title="重做 · Ctrl+Y">
          <Redo2 size={14} />
        </button>
      </div>

      {/* Stage 1: Select / Configure Fault */}
      <div className="cs-tb-group">
        <span className={`cs-stage-tag ${props.workMode === 'config' ? 'active' : ''}`}>
          <span className="cs-stage-num">1</span>
          <span>选故障</span>
        </span>
        <select
          className="cs-tb-select"
          value={props.activeFaultId}
          aria-label="切换故障场景"
          onChange={(e) => props.onSelectFault(e.target.value)}
        >
          <option value="NORMAL">NORMAL · 正常运行</option>
          {props.faults.map((f) => (
            <option key={f.id} value={f.id}>
              {f.id} · {f.name}
            </option>
          ))}
          {props.activeFaultId === 'DRAFT' && (
            <option value="DRAFT">DRAFT · 故障草稿</option>
          )}
        </select>
        <button type="button" className="cs-tb-btn" onClick={props.onCompare} title="对比正常与故障 / 不同根因测点差异">
          <Columns2 size={13} />
          <span>对比</span>
        </button>
      </div>

      {/* Stage 2: Trial Run & Propagation (never overflows 1280px in either mode!) */}
      <div className="cs-tb-group">
        <span className={`cs-stage-tag ${props.workMode === 'runtime' ? 'runtime' : ''}`}>
          <span className="cs-stage-num">2</span>
          <span>试运行</span>
        </span>
        {props.workMode === 'config' ? (
          <>
            <button type="button" className="cs-tb-btn success" onClick={props.onRunTrial} title="创建独立试运行会话并查看传播影响">
              <Play size={13} />
              <span>试运行</span>
            </button>
            <button type="button" className="cs-tb-btn" onClick={props.onStep} title="按拓扑依赖单步查看传播层级">
              <StepForward size={13} />
              <span>单步</span>
            </button>
            <button type="button" className="cs-tb-btn" onClick={props.onResetNormal} title="清除当前故障覆写，回到正常基线">
              <RotateCcw size={13} />
              <span>复位</span>
            </button>
          </>
        ) : (
          <>
            {props.isSimPlaying && (
              <button type="button" className="cs-tb-btn" onClick={props.onPause} title="暂停传播演示">
                <Pause size={13} />
              </button>
            )}
            <button type="button" className="cs-tb-btn" onClick={props.onStep} title="单步查看传播层级">
              <StepForward size={13} />
              <span>单步</span>
            </button>
            <button type="button" className="cs-tb-btn" onClick={props.onRestartFault} title="清除临时操作，重新加载故障初始状态">
              <RefreshCcw size={12} />
              <span>重开</span>
            </button>
            <button type="button" className="cs-tb-btn danger" onClick={props.onDiscardRuntime} title="放弃临时运行结果并返回配置态">
              <XCircle size={12} />
              <span>退出</span>
            </button>
          </>
        )}
      </div>

      {/* Stage 3: Training Module Authoring */}
      <div className="cs-tb-group">
        <span className="cs-stage-tag">
          <span className="cs-stage-num">3</span>
          <span>学练考</span>
        </span>
        <button type="button" className="cs-tb-btn" onClick={props.onOpenWizard} title="将当前故障转化为学习/练习/考核模块">
          <GraduationCap size={13} />
          <span>转模块</span>
        </button>
        <button type="button" className="cs-tb-btn" onClick={props.onOpenPreview} title="进入独立学员端预览已生成模块">
          <Eye size={13} />
          <span>预览</span>
        </button>
      </div>

      {/* Stage 4: Clean-Session Check & Export Pack */}
      <div className="cs-tb-group">
        <span className="cs-stage-tag">
          <span className="cs-stage-num">4</span>
          <span>出包</span>
        </span>
        <button type="button" className="cs-tb-btn" onClick={props.onRunChecks} title="运行四项导出前独立自检">
          <ClipboardCheck size={13} />
          <span>检查</span>
        </button>
        <button type="button" className="cs-tb-btn primary" onClick={props.onExportPack} title="校验并导出标准 ModulePack 配置包 (.zip)">
          <Package size={13} />
          <span>导出配置包</span>
        </button>
      </div>
    </div>
  );
}
