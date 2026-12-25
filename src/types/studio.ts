export type ComponentCategory =
  | 'power'
  | 'bus'
  | 'switch'
  | 'protection'
  | 'transformer'
  | 'ats'
  | 'testpoint'
  | 'junction'
  | 'lamp'
  | 'meter'
  | 'control'
  | 'status'
  | 'logic';

export type LogicGateType = 'AND' | 'OR' | 'NOT';

export type ZoneId = 'hv' | 'tr' | 'ats' | 'lv' | 'rtu';

export type ConnectionKind = 'hv' | 'lv' | 'signal' | 'control';

export type ViewMode = 'schematic' | 'logic' | '3d' | 'linked';

export type BottomTab =
  | 'changes'
  | 'propagation'
  | 'metrics'
  | 'logic'
  | 'logs'
  | 'checks';

export type TrainingMode = 'learning' | 'practice' | 'assessment';

export type WorkMode = 'config' | 'runtime';

export type WorkspaceSurface = 'portal' | 'workbench';

export type ImpactClass = 'root' | 'direct' | 'indirect' | 'unaffected';

export type InspectionTool = 'none' | 'gloves' | 'electroscope' | 'multimeter';

export interface Point {
  x: number;
  y: number;
}

export interface PortDef {
  id: string;
  label: string;
  side: 'top' | 'bottom' | 'left' | 'right';
}

export interface AllowedFaultOption {
  code: 'force0' | 'force1' | 'param_drop';
  label: string;
  value: 0 | 1;
  description: string;
  categoryLabel: string;
}

export interface ComponentNode {
  id: string;
  name: string;
  shortName: string;
  category: ComponentCategory;
  zone: ZoneId;
  voltageLevel: '10kV' | '0.4kV' | '24V';
  cabinetLabel: string;
  description: string;
  baseValue: 0 | 1;
  isSource?: boolean;
  supported: boolean;
  valueType: 'boolean' | 'voltage_hv' | 'voltage_lv';
  unit?: string;
  position: Point;
  inputPorts: PortDef[];
  outputPorts: PortDef[];
  allowedFaults: AllowedFaultOption[];
  modelBinding?: {
    meshId: string;
    cabinet: 'HV' | 'TR' | 'LV';
    label: string;
    bound: boolean;
  };
  gateType?: LogicGateType;
}

export interface ConnectionEdge {
  id: string;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  kind: ConnectionKind;
  label?: string;
}

export interface LogicRule {
  id: string;
  targetId: string;
  name: string;
  gateType: LogicGateType;
  inputs: string[];
  description: string;
  defaultGateType: LogicGateType;
}

export interface FaultOverride {
  targetId: string;
  value: 0 | 1;
  faultCode?: 'force0' | 'force1' | 'param_drop';
  paramNote?: string;
}

export interface FaultScenario {
  id: string;
  name: string;
  category: string;
  difficulty: '简单' | '中等' | '困难';
  description: string;
  overrides: FaultOverride[];
  expected: Record<string, number>; // strictly for verification, never solver input
  enabled: boolean;
  verified: boolean;
  isBuiltIn?: boolean;
  createdAt: string;
}

export type StepActionType =
  | '佩戴防护'
  | '打开柜门'
  | '观察仪表'
  | '选择工具'
  | '高压验电'
  | '测量测点'
  | '查看状态'
  | '判断故障'
  | '操作开关'
  | '恢复故障'
  | '确认恢复';

export interface TrainingStep {
  id: string;
  order: number;
  targetId: string;
  targetLabel: string;
  action: StepActionType;
  hint: string;
  completionCondition: string;
  scored: boolean;
  score: number;
  guideTarget: string;
  alternativeAction?: string;
}

export interface AssessmentItem {
  id: string;
  name: string;
  description: string;
  score: number;
  required: boolean;
  stepId?: string;
  targetId?: string;
  matchAction?: string;
  alternativeAction?: string;
  wrongFeedback: string;
}

export interface LearningContent {
  deviceIntro: string;
  faultSummary: string;
  normalStateText: string;
  faultStateText: string;
  affectedLinesText: string;
  keyObjects: string[];
  cameraPreset: 'overview' | 'hv' | 'tr' | 'lv';
  caption: string;
  resourceRef?: string;
  knowledgePoints: string[];
}

export interface TrainingModule {
  id: string;
  name: string;
  version: string;
  sourceFaultIds: string[];
  selectionMode: 'single' | 'multi' | 'combined' | 'random';
  modes: TrainingMode[];
  learning: LearningContent;
  practiceSteps: TrainingStep[];
  assessment: {
    examName: string;
    taskDescription: string;
    durationMinutes: number;
    difficulty: '简单' | '中等' | '困难';
    totalScore: number;
    passScore: number;
    hideAnswers: boolean;
    violationRule: string;
    items: AssessmentItem[];
  };
  validationPassed: boolean;
  createdAt: string;
  isBuiltIn?: boolean;
}

export interface OperationLog {
  id: string;
  timestamp: string;
  action: string;
  detail: string;
  targetId?: string;
  scope: 'config' | 'runtime' | 'validation';
  level: 'info' | 'warn' | 'error' | 'success';
}

export interface ValidationTraceRecord {
  id: string;
  savedAt: string;
  faultId: string;
  events: {
    time: string;
    targetId: string;
    action: string;
    detail: string;
  }[];
}

export interface ProjectData {
  schemaVersion: 'tf-studio-2.1';
  rigId: string;
  rigRevision: string;
  coreVersion: string;
  projectId: string;
  projectName: string;
  version: string;
  description: string;
  sharedDependencies: string[];
  requiredCapabilities: string[];
  components: ComponentNode[];
  connections: ConnectionEdge[];
  rules: LogicRule[];
  faults: FaultScenario[];
  trainingModules: TrainingModule[];
  validationTraces: ValidationTraceRecord[];
}

export interface StateEntry {
  componentId: string;
  componentName: string;
  zone: ZoneId;
  oldValue: number;
  newValue: number;
  unit?: string;
  reason: string;
  impactClass: ImpactClass;
  depth: number;
}

export interface PropagationWave {
  step: number;
  nodes: {
    id: string;
    name: string;
    impactClass: Exclude<ImpactClass, 'unaffected'>;
    oldValue: number;
    newValue: number;
    reason: string;
    parents: string[];
  }[];
}

export interface ValidationIssue {
  id: string;
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  targetId?: string;
  owner: '配置错误' | '业务规则冲突' | '资产缺失' | '版本不兼容' | '状态提醒';
}

export interface SimulationResult {
  baselineValues: Record<string, number>;
  values: Record<string, number>;
  inputValues: Record<string, Record<string, number>>;
  rootFaultIds: Set<string>;
  directAffectedIds: Set<string>;
  indirectAffectedIds: Set<string>;
  affectedIds: Set<string>;
  activeEdgeIds: Set<string>;
  affectedEdgeIds: Set<string>;
  unknownIds: Set<string>;
  errorIds: Set<string>;
  entries: StateEntry[];
  diffs: StateEntry[];
  waves: PropagationWave[];
  unaffectedZones: string[];
  issues: ValidationIssue[];
  hasCycle: boolean;
  topoOrder: string[];
}

export interface FourCheckResult {
  id: 'structure' | 'trigger' | 'reset' | 'scoring';
  title: string;
  status: 'pass' | 'fail' | 'unverified';
  summary: string;
  details: string[];
  targetRef?: string;
}

export interface SchematicDisplayOptions {
  showIds: boolean;
  showStates: boolean;
  onlyAffectedPath: boolean;
  showBaseline: boolean;
  showDiff: boolean;
}

export interface ModulePackManifest {
  schemaVersion: 'modulepack-2.1';
  moduleId: string;
  moduleName: string;
  moduleVersion: string;
  projectId: string;
  projectName: string;
  rigId: string;
  rigRevision: string;
  coreVersion: string;
  exportedAt: string;
  sharedDependencies: string[];
  requiredCapabilities: string[];
  disclaimer: string;
  fileDigests: Record<string, string>;
}
