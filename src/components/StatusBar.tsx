import { AlertCircle, CheckCircle2, Cpu, GraduationCap, Save } from 'lucide-react';
import type { WorkMode } from '../types/studio';

interface StatusBarProps {
  workMode: WorkMode;
  activeScenarioLabel: string;
  hasCycle: boolean;
  affectedCount: number;
  errorCount: number;
  canSaveFault: boolean;
  onOpenChecks: () => void;
  onSaveFault: () => void;
  onOpenWizard: () => void;
}

export function StatusBar(props: StatusBarProps) {
  return (
    <footer className="cs-statusbar" aria-label="状态栏">
      <div className="cs-status-group">
        <span className="cs-status-item">
          <span className={`cs-status-dot ${props.activeScenarioLabel !== 'NORMAL' ? 'fault' : 'normal'}`} />
          当前故障：<strong className="mono">{props.activeScenarioLabel}</strong>
        </span>
        <span className="cs-status-item">
          <Cpu size={11} />
          {props.hasCycle ? (
            <span style={{ color: 'var(--cs-fault)', fontWeight: 600 }}>存在拓扑环路</span>
          ) : (
            <span style={{ color: '#0e7251' }}>求解正常</span>
          )}
        </span>
        <span className="cs-status-item">
          影响组件：<strong className="mono">{props.affectedCount}</strong>
        </span>
        <span className="cs-status-item" style={{ color: props.workMode === 'runtime' ? '#a36200' : 'var(--cs-text-muted)' }}>
          模式：{props.workMode === 'runtime' ? '试运行中（隔离临时态）' : '配置态'}
        </span>
        <button
          type="button"
          onClick={props.onOpenChecks}
          className="cs-status-item"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 0,
            color: props.errorCount > 0 ? 'var(--cs-fault)' : 'var(--cs-text)',
          }}
        >
          {props.errorCount > 0 ? <AlertCircle size={12} /> : <CheckCircle2 size={12} />}
          <span>{props.errorCount} 个错误</span>
        </button>
      </div>

      {/* Exact V2.0 §3.1 Quick Handoff Buttons */}
      <div className="cs-status-group" style={{ gap: 6 }}>
        <span style={{ color: 'var(--cs-text-subtle)', fontSize: 10.5 }}>
          演示逻辑非真实工业求解器
        </span>
        <button
          type="button"
          className="cs-btn sm"
          style={{ height: 19, fontSize: 10.5, padding: '0 7px' }}
          disabled={!props.canSaveFault}
          onClick={props.onSaveFault}
        >
          <Save size={10} />
          <span>保存故障</span>
        </button>
        <button
          type="button"
          className="cs-btn sm primary"
          style={{ height: 19, fontSize: 10.5, padding: '0 8px' }}
          onClick={props.onOpenWizard}
        >
          <GraduationCap size={10} />
          <span>转为培训模块</span>
        </button>
      </div>
    </footer>
  );
}
