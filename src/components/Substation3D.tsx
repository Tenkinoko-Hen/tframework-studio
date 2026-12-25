import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Camera,
  DoorOpen,
  Gauge,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type {
  ComponentNode,
  InspectionTool,
  SimulationResult,
  TrainingStep,
} from '../types/studio';

interface Substation3DProps {
  components: ComponentNode[];
  sim: SimulationResult;
  selectedId: string | null;
  focusRequest: { id: string; nonce: number } | null;
  highlightTargetId?: string | null;
  activeTool?: InspectionTool;
  wearingGloves?: boolean;
  runtimeBannerText?: string;
  doorResetNonce?: number;
  onChangeTool?: (tool: InspectionTool) => void;
  onToggleGloves?: (wearing: boolean) => void;
  onSelectComponent: (id: string) => void;
  onToggleSwitch?: (id: string) => void;
  onRecordEvent?: (targetId: string, targetLabel: string, action: TrainingStep['action'], detail: string) => void;
  onWebGLStatus?: (mode: 'webgl' | 'fallback') => void;
  compact?: boolean;
}

type CameraPreset = 'overview' | 'hv' | 'tr' | 'lv';

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [4.6, 3.0, 6.4], target: [0.1, 1.32, 0] },
  hv: { pos: [1.85, 1.85, 4.1], target: [1.72, 1.38, 0.45] },
  tr: { pos: [-0.35, 1.75, 3.8], target: [-0.38, 1.28, 0.45] },
  lv: { pos: [-2.15, 1.8, 3.9], target: [-2.1, 1.35, 0.45] },
};

const COMP_FOCUS_MAP: Record<
  string,
  { pos: [number, number, number]; target: [number, number, number]; openDoor?: 'HV' | 'TR' | 'LV' }
> = {
  HV_IN: { pos: [1.05, 1.35, 3.3], target: [0.95, 0.92, 0.55], openDoor: 'HV' },
  QF101: { pos: [1.05, 1.8, 3.2], target: [0.95, 1.54, 0.55], openDoor: 'HV' },
  HV_BUS: { pos: [1.72, 2.05, 3.5], target: [1.72, 1.74, 0.55], openDoor: 'HV' },
  QF102: { pos: [1.72, 1.8, 3.2], target: [1.72, 1.54, 0.55], openDoor: 'HV' },
  HV_OUT: { pos: [1.72, 1.65, 3.2], target: [1.72, 1.38, 0.55], openDoor: 'HV' },
  QF103: { pos: [2.45, 1.8, 3.2], target: [2.48, 1.54, 0.55], openDoor: 'HV' },
  TP_HV: { pos: [2.45, 1.62, 3.1], target: [2.48, 1.36, 0.55], openDoor: 'HV' },
  FU103: { pos: [2.45, 1.28, 3.2], target: [2.48, 0.92, 0.55], openDoor: 'HV' },

  T1: { pos: [-0.38, 1.55, 3.4], target: [-0.38, 1.15, 0.45], openDoor: 'TR' },
  M_TR: { pos: [-0.55, 1.95, 3.2], target: [-0.55, 1.72, 0.92] },

  Q401: { pos: [-2.4, 1.85, 3.2], target: [-2.45, 1.62, 0.45], openDoor: 'LV' },
  TP_LV1: { pos: [-2.4, 1.65, 3.1], target: [-2.45, 1.42, 0.45], openDoor: 'LV' },
  SRC_BAK: { pos: [-1.75, 1.85, 3.2], target: [-1.75, 1.62, 0.45], openDoor: 'LV' },
  ATS: { pos: [-2.1, 1.65, 3.2], target: [-2.1, 1.32, 0.48], openDoor: 'LV' },
  LV_BUS: { pos: [-2.1, 1.42, 3.3], target: [-2.1, 1.12, 0.45], openDoor: 'LV' },
  QF_SIG: { pos: [-2.42, 1.25, 3.1], target: [-2.42, 0.92, 0.45], openDoor: 'LV' },
  TP_SIG: { pos: [-2.42, 1.02, 3.1], target: [-2.42, 0.68, 0.45], openDoor: 'LV' },
  QF_AUX: { pos: [-1.8, 1.25, 3.1], target: [-1.8, 0.92, 0.45], openDoor: 'LV' },
  L_SIG: { pos: [-2.55, 1.95, 3.1], target: [-2.52, 1.78, 0.5], openDoor: 'LV' },
  M_SIG: { pos: [-2.12, 2.0, 3.1], target: [-2.12, 1.88, 0.5], openDoor: 'LV' },
  M_AUX: { pos: [-1.68, 2.0, 3.1], target: [-1.68, 1.88, 0.5], openDoor: 'LV' },
  RTU: { pos: [-2.1, 2.25, 3.2], target: [-2.1, 2.12, 0.48], openDoor: 'LV' },
  READY: { pos: [-1.58, 2.25, 3.2], target: [-1.58, 2.12, 0.5], openDoor: 'LV' },
};

function makeMeterCanvas(title: string, valueText: string, energized: boolean, faulted: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  drawMeterCanvas(canvas, title, valueText, energized, faulted);
  return canvas;
}

function drawMeterCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  valueText: string,
  energized: boolean,
  faulted: boolean
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = faulted ? '#dc4141' : energized ? '#15966b' : '#475569';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, 16, 30);

  ctx.fillStyle = faulted ? '#f87171' : energized ? '#34d399' : '#fbbf24';
  ctx.font = 'bold 58px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(valueText.padStart(3, '0'), 208, 92);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('V', 216, 90);
}

function makeStencilDoorSign(lines: string[], bg = '#aeb6bf', fg = '#182026'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    if (lines.length === 1) {
      ctx.font = 'bold 46px "Microsoft YaHei", sans-serif';
      ctx.fillText(lines[0], 256, 110);
    } else {
      ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
      ctx.fillText(lines[0], 256, 82);
      ctx.fillText(lines[1], 256, 134);
    }
  }
  return canvas;
}

function makeWarningTriangleCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 14);
    ctx.lineTo(116, 108);
    ctx.lineTo(12, 108);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚡', 64, 96);
  }
  return c;
}

function checkWebGLAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
  } catch {
    return false;
  }
}

export function Substation3D(props: Substation3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglOk, setWebglOk] = useState<boolean>(() => checkWebGLAvailable());
  // Match photo: Right HV doors open by default showing the 3 RMU bays!
  const [doorOpen, setDoorOpen] = useState<{ HV: boolean; TR: boolean; LV: boolean }>({
    HV: true,
    TR: false,
    LV: true,
  });

  const [localTool, setLocalTool] = useState<InspectionTool>('none');
  const [localGloves, setLocalGloves] = useState(false);

  const activeTool = props.activeTool ?? localTool;
  const wearingGloves = props.wearingGloves ?? localGloves;

  const selectTool = (next: InspectionTool) => {
    const resolved = activeTool === next ? 'none' : next;
    setLocalTool(resolved);
    props.onChangeTool?.(resolved);
    if (resolved === 'electroscope') {
      props.onRecordEvent?.('ELECTROSCOPE', '10kV验电器', '选择工具', '选用 10kV 高压验电器');
    } else if (resolved === 'multimeter') {
      props.onRecordEvent?.('MULTIMETER', '低压万用表', '选择工具', '选用 0.4kV 数字万用表');
    }
  };

  const toggleGloves = () => {
    const next = !wearingGloves;
    setLocalGloves(next);
    props.onToggleGloves?.(next);
    if (next) {
      props.onRecordEvent?.('GLOVES', '绝缘手套', '佩戴防护', '已佩戴高压绝缘手套');
    }
  };

  const [probeReadout, setProbeReadout] = useState<{
    id: string;
    text: string;
    warn?: boolean;
  } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const simRef = useRef(props.sim);
  simRef.current = props.sim;
  const componentsRef = useRef(props.components);
  componentsRef.current = props.components;
  const selectedIdRef = useRef(props.selectedId);
  selectedIdRef.current = props.selectedId;
  const highlightTargetRef = useRef(props.highlightTargetId ?? null);
  highlightTargetRef.current = props.highlightTargetId ?? null;
  const doorOpenRef = useRef(doorOpen);
  doorOpenRef.current = doorOpen;
  const toolRef = useRef(activeTool);
  toolRef.current = activeTool;
  const glovesRef = useRef(wearingGloves);
  glovesRef.current = wearingGloves;

  const callbacksRef = useRef({
    onSelectComponent: props.onSelectComponent,
    onToggleSwitch: props.onToggleSwitch,
    onRecordEvent: props.onRecordEvent,
  });
  callbacksRef.current = {
    onSelectComponent: props.onSelectComponent,
    onToggleSwitch: props.onToggleSwitch,
    onRecordEvent: props.onRecordEvent,
  };

  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  const sceneHandlesRef = useRef<{
    lampMats: Record<string, THREE.MeshStandardMaterial>;
    switchPivots: Record<string, THREE.Group>;
    fuseMats: Record<string, THREE.MeshStandardMaterial>;
    meterCanvases: Record<string, { title: string; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }>;
    busMats: Record<string, THREE.MeshStandardMaterial>;
    doorPivots: {
      LV: THREE.Group;
      TR_L: THREE.Group;
      TR_R: THREE.Group;
      HV_L: THREE.Group;
      HV_R: THREE.Group;
    };
    selectionRing: THREE.Mesh;
    compMeshes: Map<string, THREE.Object3D>;
    guideRing: THREE.Mesh;
  } | null>(null);

  useEffect(() => {
    props.onWebGLStatus?.(webglOk ? 'webgl' : 'fallback');
  }, [webglOk]);

  useEffect(() => {
    if (props.doorResetNonce !== undefined && props.doorResetNonce > 0) {
      setDoorOpen({ HV: true, TR: false, LV: true });
      setProbeReadout(null);
    }
  }, [props.doorResetNonce]);

  const flyToPreset = (preset: CameraPreset) => {
    const p = CAMERA_PRESETS[preset];
    cameraGoalRef.current = {
      pos: new THREE.Vector3(...p.pos),
      target: new THREE.Vector3(...p.target),
    };
  };

  useEffect(() => {
    if (!props.focusRequest) return;
    const cfg = COMP_FOCUS_MAP[props.focusRequest.id];
    if (cfg) {
      if (cfg.openDoor) {
        setDoorOpen((prev) => ({ ...prev, [cfg.openDoor!]: true }));
      }
      cameraGoalRef.current = {
        pos: new THREE.Vector3(...cfg.pos),
        target: new THREE.Vector3(...cfg.target),
      };
    }
  }, [props.focusRequest]);

  // Build Procedural 3D Railway Telecontrol Box Substation (`铁路电力远动箱变`)
  useEffect(() => {
    if (!webglOk || !mountRef.current) return;
    const container = mountRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    } catch {
      setWebglOk(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 400);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#c8daf0');
    scene.fog = new THREE.Fog('#c8daf0', 16, 34);

    const camera = new THREE.PerspectiveCamera(
      39,
      (container.clientWidth || 640) / (container.clientHeight || 400),
      0.1,
      60
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.minDistance = 1.7;
    controls.maxDistance = 16;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.addEventListener('start', () => {
      cameraGoalRef.current = null;
    });

    // Clear daylight sky lighting matching the reference outdoor railway yard
    scene.add(new THREE.HemisphereLight('#f4f9ff', '#8e9aab', 1.2));
    const sun = new THREE.DirectionalLight('#fffdf8', 1.55);
    sun.position.set(5.5, 9.5, 7.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 26;
    sun.shadow.camera.left = -6.5;
    sun.shadow.camera.right = 6.5;
    sun.shadow.camera.top = 6.5;
    sun.shadow.camera.bottom = -6.5;
    scene.add(sun);

    const fill = new THREE.DirectionalLight('#dbeafe', 0.5);
    fill.position.set(-6, 3.5, 4);
    scene.add(fill);

    // Concrete railway station apron & perimeter wall
    const yard = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({ color: '#d7dce2', roughness: 0.92 })
    );
    yard.rotation.x = -Math.PI / 2;
    yard.receiveShadow = true;
    scene.add(yard);

    const rearFence = new THREE.Mesh(
      new THREE.BoxGeometry(22, 1.8, 0.22),
      new THREE.MeshStandardMaterial({ color: '#c4c9cf', roughness: 0.88 })
    );
    rearFence.position.set(0, 0.9, -3.4);
    rearFence.receiveShadow = true;
    scene.add(rearFence);

    // Granite / concrete plinth foundation (exact match to photo!)
    const granitePlinth = new THREE.Mesh(
      new THREE.BoxGeometry(6.48, 0.26, 2.24),
      new THREE.MeshStandardMaterial({ color: '#7c8288', roughness: 0.86 })
    );
    granitePlinth.position.set(0, 0.13, 0);
    granitePlinth.castShadow = true;
    granitePlinth.receiveShadow = true;
    scene.add(granitePlinth);

    // Materials matching the photo: dark forest-green shell, silver-grey roof & outer doors, light-grey RMU panels
    const greenBodyMat = new THREE.MeshStandardMaterial({ color: '#213829', roughness: 0.52, metalness: 0.22 });
    const greenSkirtMat = new THREE.MeshStandardMaterial({ color: '#16271c', roughness: 0.55, metalness: 0.3 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#cfd6de', roughness: 0.42, metalness: 0.2 });
    const outerDoorMat = new THREE.MeshStandardMaterial({ color: '#adb6bf', roughness: 0.44, metalness: 0.24 });
    const rmuMetalMat = new THREE.MeshStandardMaterial({ color: '#c8d0d8', roughness: 0.38, metalness: 0.28 });
    const darkBayMat = new THREE.MeshStandardMaterial({ color: '#1e262c', roughness: 0.72, metalness: 0.2 });
    const handleMetal = new THREE.MeshStandardMaterial({ color: '#cdd5dd', roughness: 0.28, metalness: 0.75 });

    // Base steel channel + 3 lifting hooks (`吊钩` visible along front base in photo!)
    const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.14, 1.94), greenSkirtMat);
    baseSkirt.position.set(0, 0.33, 0);
    scene.add(baseSkirt);

    for (const hx of [-2.35, -0.35, 1.95]) {
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 10, 20), handleMetal);
      hook.position.set(hx, 0.33, 0.99);
      scene.add(hook);
    }

    // Main forest-green box enclosure (x: -3.05 .. +3.05, y: 0.40 .. 2.52, z: -0.92 .. +0.92)
    const boxW = 6.1;
    const boxH = 2.12;
    const boxD = 1.84;
    const centerY = 1.46;

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(boxW, boxH, 0.12), greenBodyMat);
    backWall.position.set(0, centerY, -boxD / 2 + 0.06);
    backWall.castShadow = true;
    scene.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, boxH, boxD), greenBodyMat);
    leftWall.position.set(-boxW / 2 + 0.06, centerY, 0);
    leftWall.castShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, boxH, boxD), greenBodyMat);
    rightWall.position.set(boxW / 2 - 0.06, centerY, 0);
    rightWall.castShadow = true;
    scene.add(rightWall);

    const interiorBack = new THREE.Mesh(new THREE.BoxGeometry(boxW - 0.24, boxH - 0.12, 0.04), darkBayMat);
    interiorBack.position.set(0, centerY, 0.14);
    scene.add(interiorBack);

    // Front vertical mullions dividing [Left: LV室 (-2.95..-1.25)] | [Mid: 变压器室 (-1.15..0.42)] | [Right: 高压室 (0.52..2.95)]
    for (const mx of [-1.2, 0.47]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, boxH, 0.86), greenBodyMat);
      post.position.set(mx, centerY, 0.49);
      scene.add(post);
    }

    // Top fascia beam
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(boxW, 0.1, boxD), greenBodyMat);
    topBeam.position.set(0, 2.52, 0);
    scene.add(topBeam);

    // Overhanging silver-grey pitched roof (matching photo!)
    const roofEave = new THREE.Mesh(new THREE.BoxGeometry(boxW + 0.44, 0.11, boxD + 0.42), roofMat);
    roofEave.position.set(0, 2.62, 0.04);
    roofEave.castShadow = true;
    scene.add(roofEave);

    const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(boxW + 0.16, 0.09, boxD + 0.12), roofMat);
    roofCrown.position.set(0, 2.71, 0.04);
    scene.add(roofCrown);

    // Interactive registries
    const interactiveMeshes: THREE.Object3D[] = [];
    const compMeshes = new Map<string, THREE.Object3D>();
    const lampMats: Record<string, THREE.MeshStandardMaterial> = {};
    const switchPivots: Record<string, THREE.Group> = {};
    const fuseMats: Record<string, THREE.MeshStandardMaterial> = {};
    const busMats: Record<string, THREE.MeshStandardMaterial> = {};
    const meterCanvases: Record<string, { title: string; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }> = {};

    const tagInteractive = (obj: THREE.Object3D, compId: string, role?: string) => {
      obj.userData.compId = compId;
      obj.userData.role = role ?? 'component';
      obj.traverse((ch) => {
        ch.userData.compId = compId;
        ch.userData.role = role ?? 'component';
      });
      interactiveMeshes.push(obj);
      if (!compMeshes.has(compId)) compMeshes.set(compId, obj);
    };

    const warnTex = new THREE.CanvasTexture(makeWarningTriangleCanvas());
    const phaseYellow = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.35, metalness: 0.4 });
    const phaseGreen = new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.35, metalness: 0.4 });
    const phaseRed = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.4 });

    /* ========== RIGHT BAY: 10kV 高压环网室 (3 Side-by-Side RMU Switchgear Bays: 101 / 102 / 103) ========== */
    const rmuCenters = [
      { x: 0.94, code: '101进线', swId: 'QF101' },
      { x: 1.72, code: '102环网', swId: 'QF102' },
      { x: 2.50, code: '103主变', swId: 'QF103' },
    ];

    // 10kV Mimic Horizontal Copper Busbar across all 3 RMU bays (`HV_BUS`)
    const hvBusMat = new THREE.MeshStandardMaterial({
      color: '#0f766e',
      emissive: '#0f766e',
      emissiveIntensity: 0.25,
      metalness: 0.55,
      roughness: 0.3,
    });
    busMats.HV_BUS = hvBusMat;
    const hvBusBar = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.065, 0.06), hvBusMat);
    hvBusBar.position.set(1.72, 1.73, 0.64);
    scene.add(hvBusBar);
    tagInteractive(hvBusBar, 'HV_BUS');

    rmuCenters.forEach((bay, idx) => {
      // Main light-grey RMU bay chassis
      const bayChassis = new THREE.Mesh(new THREE.BoxGeometry(0.74, 1.98, 0.44), rmuMetalMat);
      bayChassis.position.set(bay.x, 1.43, 0.39);
      bayChassis.castShadow = true;
      scene.add(bayChassis);

      // Top tier: Secondary Protection / Terminal Box (`二次微机综保小室`, exactly like top row in photo!)
      const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.36, 0.14), new THREE.MeshStandardMaterial({ color: '#dce2e8', roughness: 0.36 }));
      topBox.position.set(bay.x, 2.18, 0.62);
      scene.add(topBox);
      const relayScreen = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.03), new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.2 }));
      relayScreen.position.set(bay.x - 0.12, 2.19, 0.695);
      scene.add(relayScreen);

      // Middle tier: Mimic Diagram & 3-Position Load Switch Panel (`一次模拟母线操作盘`)
      const midPanel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.44, 0.05), new THREE.MeshStandardMaterial({ color: '#bcc5ce', roughness: 0.4 }));
      midPanel.position.set(bay.x, 1.54, 0.615);
      scene.add(midPanel);

      // Switch mechanism & rotary blade handle (`QF101` / `QF102` / `QF103`)
      const swGroup = new THREE.Group();
      swGroup.position.set(bay.x, 1.54, 0.645);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 20), darkBayMat);
      collar.rotation.x = Math.PI / 2;
      swGroup.add(collar);
      const pivot = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.15, 0.05), new THREE.MeshStandardMaterial({ color: '#15966b', roughness: 0.3 }));
      pivot.add(handle);
      swGroup.add(pivot);
      switchPivots[bay.swId] = pivot;
      scene.add(swGroup);
      tagInteractive(swGroup, bay.swId, 'switch');

      // Lower tier: HV Cable / Fuse Chamber (`电缆室` with yellow ⚡ decal + viewing window + A/B/C three-phase boots!)
      const lowChamberRecess = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.78, 0.22), darkBayMat);
      lowChamberRecess.position.set(bay.x, 0.86, 0.54);
      scene.add(lowChamberRecess);

      // Yellow/Green/Red 3-phase HV busbars / cable boots visible inside chamber (just like the photo!)
      [-0.14, 0, 0.14].forEach((dx, pi) => {
        const pMat = pi === 0 ? phaseYellow : pi === 1 ? phaseGreen : phaseRed;
        const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.56, 12), pMat);
        boot.position.set(bay.x + dx, 0.84, 0.56);
        scene.add(boot);
      });

      // Partial cable cover door with ⚡ warning triangle
      const coverW = idx === 1 ? 0.18 : 0.66; // middle bay semi-open revealing 3-phase cables like the photo!
      const cableCover = new THREE.Mesh(new THREE.BoxGeometry(coverW, 0.8, 0.04), rmuMetalMat);
      cableCover.position.set(idx === 1 ? bay.x - 0.24 : bay.x, 0.86, 0.66);
      scene.add(cableCover);

      const warnPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.16),
        new THREE.MeshBasicMaterial({ map: warnTex, transparent: true })
      );
      warnPlane.position.set(idx === 1 ? bay.x - 0.24 : bay.x, 1.08, 0.685);
      scene.add(warnPlane);

      if (idx === 0) {
        // Tag 101 cable incoming unit as `HV_IN`
        tagInteractive(cableCover, 'HV_IN');
        tagInteractive(lowChamberRecess, 'HV_IN');
      } else if (idx === 1) {
        // 102 Bay VPIS High-voltage indicator (`HV_OUT`)
        const vpisMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.8 });
        lampMats.HV_OUT = vpisMat;
        const vpis = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.04), vpisMat);
        vpis.position.set(bay.x + 0.18, 1.39, 0.645);
        scene.add(vpis);
        tagInteractive(vpis, 'HV_OUT', 'lamp');
      } else if (idx === 2) {
        // 103 Bay: 10kV Electroscope Test Point (`TP_HV`) & HV Current-Limiting Fuse (`FU103`)
        const tpHvMat = new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.8, roughness: 0.2 });
        lampMats.TP_HV = tpHvMat;
        const tpHv = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 16), tpHvMat);
        tpHv.rotation.x = Math.PI / 2;
        tpHv.position.set(bay.x + 0.2, 1.38, 0.65);
        scene.add(tpHv);
        tagInteractive(tpHv, 'TP_HV', 'testpoint');

        const fuMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.3 });
        fuseMats.FU103 = fuMat;
        const fuBlock = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.08), fuMat);
        fuBlock.position.set(bay.x, 0.84, 0.69);
        scene.add(fuBlock);
        tagInteractive(fuBlock, 'FU103', 'protection');
      }
    });

    /* ========== MIDDLE BAY: 10/0.4kV 变压器室 (`T1` & `M_TR`) ========== */
    const trGroup = new THREE.Group();
    trGroup.position.set(-0.38, 0.96, 0.38);
    const trCoreBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.56), darkBayMat);
    trGroup.add(trCoreBase);
    const coilMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.48, metalness: 0.18 });
    [-0.36, 0, 0.36].forEach((cx, ci) => {
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.78, 20), coilMat);
      coil.position.set(cx, 0.46, 0);
      coil.castShadow = true;
      trGroup.add(coil);
      const bushing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.04, 0.22, 12),
        ci === 0 ? phaseYellow : ci === 1 ? phaseGreen : phaseRed
      );
      bushing.position.set(cx, 0.94, 0.08);
      trGroup.add(bushing);
    });
    const trStatusMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.35 });
    fuseMats.T1 = trStatusMat;
    const trStatusBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.1), trStatusMat);
    trStatusBar.position.set(0, 0.86, 0.24);
    trGroup.add(trStatusBar);
    scene.add(trGroup);
    tagInteractive(trGroup, 'T1', 'protection');

    /* ========== LEFT BAY: 0.4kV 低压室 + ATS 双电源 + RTU 远动屏 ========== */
    const lvBackboard = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.98, 0.24), rmuMetalMat);
    lvBackboard.position.set(-2.1, 1.43, 0.32);
    scene.add(lvBackboard);

    const buildLvBreaker = (id: string, x: number, y: number) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, 0.46);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.1), darkBayMat);
      grp.add(body);
      const pivot = new THREE.Group();
      pivot.position.set(0, 0, 0.06);
      const toggle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), new THREE.MeshStandardMaterial({ color: '#15966b', roughness: 0.35 }));
      pivot.add(toggle);
      grp.add(pivot);
      switchPivots[id] = pivot;
      scene.add(grp);
      tagInteractive(grp, id, 'switch');
    };

    // Top row of LV cabinet: RTU Telecontrol unit + READY status lamp + Digital meters M_SIG / M_AUX / L_SIG
    const rtuBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.1), new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.38 }));
    rtuBox.position.set(-2.22, 2.18, 0.48);
    scene.add(rtuBox);
    tagInteractive(rtuBox, 'RTU', 'switch');

    const readyMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.85 });
    lampMats.READY = readyMat;
    const readyLens = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), readyMat);
    readyLens.position.set(-1.58, 2.18, 0.5);
    scene.add(readyLens);
    tagInteractive(readyLens, 'READY', 'lamp');

    const addPanelMeter = (id: string, title: string, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
      const mc = makeMeterCanvas(title, '400', true, false);
      const tex = new THREE.CanvasTexture(mc);
      meterCanvases[id] = { title, canvas: mc, tex };
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.05), darkBayMat);
      bezel.position.set(x, y, z);
      parent.add(bezel);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.18), new THREE.MeshBasicMaterial({ map: tex }));
      scr.position.set(x, y, z + 0.028);
      parent.add(scr);
      tagInteractive(bezel, id, 'meter');
      tagInteractive(scr, id, 'meter');
    };

    const lSigMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.85 });
    lampMats.L_SIG = lSigMat;
    const lSigLens = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), lSigMat);
    lSigLens.position.set(-2.62, 1.9, 0.49);
    scene.add(lSigLens);
    tagInteractive(lSigLens, 'L_SIG', 'lamp');

    addPanelMeter('M_SIG', '信号 M_SIG', -2.2, 1.9, 0.47);
    addPanelMeter('M_AUX', '综合 M_AUX', -1.68, 1.9, 0.47);

    // Upper-Mid: Q401 (I路主进线), TP_LV1, SRC_BAK (II路备用), ATS Dual-Power Switch
    buildLvBreaker('Q401', -2.46, 1.6);

    const tpLv1Mat = new THREE.MeshStandardMaterial({ color: '#22c55e', metalness: 0.7, roughness: 0.25 });
    lampMats.TP_LV1 = tpLv1Mat;
    const tpLv1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 16), tpLv1Mat);
    tpLv1.rotation.x = Math.PI / 2;
    tpLv1.position.set(-2.46, 1.4, 0.49);
    scene.add(tpLv1);
    tagInteractive(tpLv1, 'TP_LV1', 'testpoint');

    const bakMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.35 });
    lampMats.SRC_BAK = bakMat;
    const bakUnit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.1), bakMat);
    bakUnit.position.set(-1.72, 1.56, 0.47);
    scene.add(bakUnit);
    tagInteractive(bakUnit, 'SRC_BAK', 'switch');

    // Prominent ATS Dual-Power Controller Unit
    const atsMat = new THREE.MeshStandardMaterial({ color: '#15966b', emissive: '#15966b', emissiveIntensity: 0.28 });
    fuseMats.ATS = atsMat;
    const atsBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.12), atsMat);
    atsBox.position.set(-2.1, 1.3, 0.48);
    scene.add(atsBox);
    tagInteractive(atsBox, 'ATS', 'protection');

    // 0.4kV Horizontal Busbar (`LV_BUS`)
    const lvBusMat = new THREE.MeshStandardMaterial({ color: '#15966b', metalness: 0.6, roughness: 0.3 });
    busMats.LV_BUS = lvBusMat;
    const lvBusMesh = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.07, 0.06), lvBusMat);
    lvBusMesh.position.set(-2.1, 1.1, 0.46);
    scene.add(lvBusMesh);
    tagInteractive(lvBusMesh, 'LV_BUS');

    // Lower: Feeder Breakers `QF_SIG`, `TP_SIG`, `QF_AUX`
    buildLvBreaker('QF_SIG', -2.42, 0.88);
    buildLvBreaker('QF_AUX', -1.78, 0.88);

    const tpSigMat = new THREE.MeshStandardMaterial({ color: '#22c55e', metalness: 0.7, roughness: 0.25 });
    lampMats.TP_SIG = tpSigMat;
    const tpSig = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.06, 16), tpSigMat);
    tpSig.rotation.x = Math.PI / 2;
    tpSig.position.set(-2.42, 0.65, 0.49);
    scene.add(tpSig);
    tagInteractive(tpSig, 'TP_SIG', 'testpoint');

    /* ========== OUTER HINGED STEEL DOORS (Matching the Photo's Stamped Labels & Louvers!) ========== */
    const buildOuterDoorLeaf = (
      doorKey: 'DOOR_LV' | 'DOOR_TR' | 'DOOR_HV',
      hingeX: number,
      width: number,
      swingSign: -1 | 1,
      frontLines: string[],
      innerLines?: string[],
      withLouvers?: boolean,
      mountMTr?: boolean
    ) => {
      const pivot = new THREE.Group();
      pivot.position.set(hingeX, 1.43, 0.92);
      const cx = swingSign === 1 ? width / 2 : -width / 2;

      const leaf = new THREE.Mesh(new THREE.BoxGeometry(width - 0.02, 2.02, 0.05), outerDoorMat);
      leaf.position.set(cx, 0, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      pivot.add(leaf);
      tagInteractive(leaf, doorKey, 'door');

      // Vertical silver handle latch
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.07), handleMetal);
      latch.position.set(swingSign === 1 ? width - 0.12 : -width + 0.12, -0.08, 0.04);
      pivot.add(latch);
      tagInteractive(latch, doorKey, 'door');

      // Front stamped label
      if (frontLines.length > 0) {
        const fTex = new THREE.CanvasTexture(makeStencilDoorSign(frontLines));
        const fSign = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.min(width * 0.82, 0.95), 0.34),
          new THREE.MeshBasicMaterial({ map: fTex })
        );
        fSign.position.set(cx, 0.62, 0.028);
        pivot.add(fSign);
      }

      // Inner stamped label (visible when swung open 130° outward, just like "铁路电力远动箱变" & "一级贯通 低压室" in photo!)
      if (innerLines && innerLines.length > 0) {
        const iTex = new THREE.CanvasTexture(makeStencilDoorSign(innerLines));
        const iSign = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.min(width * 0.86, 1.05), 0.36),
          new THREE.MeshBasicMaterial({ map: iTex })
        );
        iSign.rotation.y = Math.PI;
        iSign.position.set(cx, 0.62, -0.028);
        pivot.add(iSign);
      }

      if (withLouvers) {
        const grille = new THREE.Mesh(
          new THREE.BoxGeometry(width * 0.68, 0.78, 0.065),
          new THREE.MeshStandardMaterial({ color: '#7b848e', roughness: 0.6, metalness: 0.35 })
        );
        grille.position.set(cx, -0.18, 0);
        pivot.add(grille);
      }

      if (mountMTr) {
        // Mount `M_TR` telemetry box on the transformer door leaf (visible closed or open!)
        addPanelMeter('M_TR', '主变 M_TR', cx, 0.28, 0.032, pivot);
      }

      scene.add(pivot);
      return pivot;
    };

    // Left LV Door: hinges on left (-2.96), swings outward left
    const doorLV = buildOuterDoorLeaf('DOOR_LV', -2.96, 1.7, 1, ['一级贯通', '低压室'], ['一级贯通', '低压室']);
    // Center TR Double Doors: left leaf hinges at -1.14 (has M_TR & louver), right leaf hinges at +0.41
    const doorTR_L = buildOuterDoorLeaf('DOOR_TR', -1.14, 0.77, 1, ['一级贯通', '变压器室'], ['一级贯通', '变压器室'], true, true);
    const doorTR_R = buildOuterDoorLeaf('DOOR_TR', 0.41, 0.77, -1, ['10/0.4kV', '变压器室'], undefined, true, false);
    // Right HV Wide Double Doors: left leaf hinges at +0.53, right leaf hinges at +2.96 (inner stamped "铁路电力远动箱变"!)
    const doorHV_L = buildOuterDoorLeaf('DOOR_HV', 0.53, 1.21, 1, ['一级贯通', '10kV高压室'], ['一级贯通', '高压环网室'], true);
    const doorHV_R = buildOuterDoorLeaf('DOOR_HV', 2.96, 1.21, -1, ['铁路电力远动箱变'], ['铁路电力远动箱变']);

    // Selection & Practice Guide Rings
    const selectionRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.022, 12, 32),
      new THREE.MeshBasicMaterial({ color: '#1769d2' })
    );
    selectionRing.visible = false;
    scene.add(selectionRing);

    const guideRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.028, 12, 32),
      new THREE.MeshBasicMaterial({ color: '#ea940c' })
    );
    guideRing.visible = false;
    scene.add(guideRing);

    sceneHandlesRef.current = {
      lampMats,
      switchPivots,
      fuseMats,
      meterCanvases,
      busMats,
      doorPivots: { LV: doorLV, TR_L: doorTR_L, TR_R: doorTR_R, HV_L: doorHV_L, HV_R: doorHV_R },
      selectionRing,
      compMeshes,
      guideRing,
    };

    // Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const getHit = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, true);
      return hits.find((h) => h.object.userData.compId) ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const hit = getHit(e);
      if (hit) {
        renderer.domElement.style.cursor = 'pointer';
        setHoveredId(hit.object.userData.compId);
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredId(null);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const hit = getHit(e);
      if (!hit) return;
      const id: string = hit.object.userData.compId;
      const role: string = hit.object.userData.role;

      if (id.startsWith('DOOR_')) {
        const key = id.replace('DOOR_', '') as 'HV' | 'TR' | 'LV';
        const nextOpen = !doorOpenRef.current[key];
        setDoorOpen((prev) => ({ ...prev, [key]: nextOpen }));
        const labelMap = { HV: '高压室柜门', TR: '变压器室柜门', LV: '低压室柜门' };
        callbacksRef.current.onRecordEvent?.(
          id,
          labelMap[key],
          '打开柜门',
          `${nextOpen ? '打开' : '关闭'}${labelMap[key]}`
        );
        return;
      }

      const sim = simRef.current;
      const comp = componentsRef.current.find((c) => c.id === id);
      const val = sim.values[id] ?? 0;
      const tool = toolRef.current;

      // 10kV High-Voltage Electroscope Mode (`验电器`)
      if (tool === 'electroscope') {
        callbacksRef.current.onSelectComponent(id);
        if (comp?.voltageLevel !== '10kV') {
          setProbeReadout({
            id,
            warn: true,
            text: `提示：${id} 为 ${comp?.voltageLevel ?? '0.4kV'} 低压回路，请改用「低压万用表」测量电压。`,
          });
          return;
        }
        const gloveHint = glovesRef.current ? '（已规范佩戴绝缘手套）' : '（提醒：高压验电前应佩戴绝缘手套！）';
        const energized = val > 0;
        setProbeReadout({
          id,
          warn: !glovesRef.current,
          text: energized
            ? `10kV验电器声光报警：10.0 kV 高压有电 ${gloveHint}`
            : `10kV验电器无声光指示：0 kV 已失压无电 ${gloveHint}`,
        });
        callbacksRef.current.onRecordEvent?.(
          id,
          comp.name,
          '高压验电',
          `用10kV验电器核验 ${id}：${energized ? '10kV带电' : '0kV无电'}`
        );
        return;
      }

      // Low-Voltage Digital Multimeter Mode (`万用表`) with 10kV Safety Interlock!
      if (tool === 'multimeter') {
        callbacksRef.current.onSelectComponent(id);
        if (comp?.voltageLevel === '10kV') {
          setProbeReadout({
            id,
            warn: true,
            text: `安全规程拦截：${id} 属 10kV 高压带电间隔，严禁用低压万用表直测！请切换「10kV验电器」。`,
          });
          return;
        }
        const displayV = val > 0 ? 400 : 0;
        setProbeReadout({
          id,
          text: `万用表读数：${displayV}.0 V（${comp?.name ?? id} · 逻辑=${val > 0 ? 1 : 0}）`,
        });
        callbacksRef.current.onRecordEvent?.(
          id,
          comp?.name ?? id,
          '测量测点',
          `使用万用表测量 ${id}，读数 ${displayV}.0 V`
        );
        return;
      }

      if (role === 'switch') {
        callbacksRef.current.onSelectComponent(id);
        callbacksRef.current.onToggleSwitch?.(id);
        callbacksRef.current.onRecordEvent?.(id, comp?.name ?? id, '操作开关', `操作开关 ${id}`);
        return;
      }

      if (role === 'meter') {
        setProbeReadout({
          id,
          text: `表计 ${id}（${comp?.shortName ?? ''}）当前显示：${val} ${comp?.unit ?? 'V'}`,
        });
        callbacksRef.current.onRecordEvent?.(id, comp?.name ?? id, '观察仪表', `观察表计 ${id} 读数=${val}V`);
      } else if (role === 'lamp') {
        callbacksRef.current.onRecordEvent?.(id, comp?.name ?? id, '查看状态', `查看指示器 ${id} 状态=${val > 0 ? '带电亮' : '失电灭'}`);
      }

      callbacksRef.current.onSelectComponent(id);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const handles = sceneHandlesRef.current;
      const sim = simRef.current;

      if (handles) {
        // Smooth outward swing angles matching the photo!
        const tgtLV = doorOpenRef.current.LV ? -1.82 : 0;
        const tgtTRL = doorOpenRef.current.TR ? -1.55 : 0;
        const tgtTRR = doorOpenRef.current.TR ? 1.62 : 0;
        const tgtHVL = doorOpenRef.current.HV ? -1.62 : 0;
        const tgtHVR = doorOpenRef.current.HV ? 1.88 : 0;

        handles.doorPivots.LV.rotation.y += (tgtLV - handles.doorPivots.LV.rotation.y) * 0.1;
        handles.doorPivots.TR_L.rotation.y += (tgtTRL - handles.doorPivots.TR_L.rotation.y) * 0.1;
        handles.doorPivots.TR_R.rotation.y += (tgtTRR - handles.doorPivots.TR_R.rotation.y) * 0.1;
        handles.doorPivots.HV_L.rotation.y += (tgtHVL - handles.doorPivots.HV_L.rotation.y) * 0.1;
        handles.doorPivots.HV_R.rotation.y += (tgtHVR - handles.doorPivots.HV_R.rotation.y) * 0.1;

        // Busbars
        for (const [bId, bMat] of Object.entries(handles.busMats)) {
          const bVal = sim.values[bId] ?? 0;
          const bAff = sim.affectedIds.has(bId);
          bMat.color.set(bAff ? '#ea940c' : bVal > 0 ? '#15966b' : '#64748b');
        }

        // Lamps & Testpoints
        for (const [id, mat] of Object.entries(handles.lampMats)) {
          const v = sim.values[id] ?? 0;
          const isRoot = sim.rootFaultIds.has(id);
          const isAff = sim.affectedIds.has(id);
          if (id.startsWith('TP_')) {
            mat.color.set(isRoot ? '#dc4141' : isAff ? '#ea940c' : v > 0 ? '#22c55e' : '#94a3b8');
          } else {
            mat.color.set(isRoot ? '#dc4141' : v > 0 ? '#15966b' : '#475569');
            mat.emissive.set(isRoot ? '#dc4141' : v > 0 ? '#10b981' : '#000000');
            mat.emissiveIntensity = isRoot ? 0.6 + Math.sin(t * 6) * 0.25 : v > 0 ? 0.85 : 0;
          }
        }

        // Switches
        for (const [id, pivot] of Object.entries(handles.switchPivots)) {
          const v = sim.values[id] ?? 0;
          const isRoot = sim.rootFaultIds.has(id);
          const tgtRot = v > 0 ? 0 : -0.82;
          pivot.rotation.z += (tgtRot - pivot.rotation.z) * 0.16;
          const mesh = pivot.children[0] as THREE.Mesh | undefined;
          if (mesh) {
            (mesh.material as THREE.MeshStandardMaterial).color.set(
              isRoot ? '#dc4141' : v > 0 ? '#15966b' : '#94a3b8'
            );
          }
        }

        // Fuse / Transformer / ATS status blocks
        for (const [id, mat] of Object.entries(handles.fuseMats)) {
          const v = sim.values[id] ?? 0;
          const isRoot = sim.rootFaultIds.has(id);
          const isAff = sim.affectedIds.has(id);
          const isAtsBackup = id === 'ATS' && (sim.values.TP_LV1 ?? 0) === 0 && v > 0;
          const c = isRoot ? '#dc4141' : isAff || isAtsBackup ? '#ea940c' : v > 0 ? '#15966b' : '#64748b';
          mat.color.set(c);
          mat.emissive.set(isRoot ? '#dc4141' : isAff || isAtsBackup ? '#ea940c' : '#000000');
          mat.emissiveIntensity = isRoot ? 0.65 + Math.sin(t * 6) * 0.25 : isAff || isAtsBackup ? 0.45 : 0;
        }

        // Rings
        const selId = selectedIdRef.current;
        const selObj = selId ? handles.compMeshes.get(selId) : undefined;
        if (selObj) {
          const wp = new THREE.Vector3();
          selObj.getWorldPosition(wp);
          handles.selectionRing.position.set(wp.x, wp.y, wp.z + 0.13);
          handles.selectionRing.visible = true;
          const s = 1 + Math.sin(t * 4) * 0.06;
          handles.selectionRing.scale.set(s, s, 1);
        } else {
          handles.selectionRing.visible = false;
        }

        const gId = highlightTargetRef.current;
        const gObj = gId ? handles.compMeshes.get(gId) : undefined;
        if (gObj) {
          const gp = new THREE.Vector3();
          gObj.getWorldPosition(gp);
          handles.guideRing.position.set(gp.x, gp.y, gp.z + 0.17);
          handles.guideRing.visible = true;
          const gs = 1 + Math.sin(t * 5) * 0.12;
          handles.guideRing.scale.set(gs, gs, 1);
        } else {
          handles.guideRing.visible = false;
        }
      }

      if (cameraGoalRef.current) {
        camera.position.lerp(cameraGoalRef.current.pos, 0.09);
        controls.target.lerp(cameraGoalRef.current.target, 0.09);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04) {
          cameraGoalRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
    };
  }, [webglOk]);

  useEffect(() => {
    const handles = sceneHandlesRef.current;
    if (!handles) return;
    for (const [id, entry] of Object.entries(handles.meterCanvases)) {
      const val = props.sim.values[id] ?? 0;
      const faulted = props.sim.rootFaultIds.has(id) || props.sim.affectedIds.has(id);
      drawMeterCanvas(entry.canvas, entry.title, String(val), val > 0, faulted);
      entry.tex.needsUpdate = true;
    }
  }, [props.sim]);

  const compNameMap = useMemo(
    () => new Map(props.components.map((c) => [c.id, c.name])),
    [props.components]
  );

  // Fallback SVG Isometric View if WebGL unavailable
  if (!webglOk) {
    return (
      <div style={{ width: '100%', height: '100%', background: '#dbe5f0', position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div className="cs-alert-box warn" style={{ position: 'absolute', top: 10, left: 10, right: 10 }}>
          <div>当前环境不支持 WebGL，已切换为 <strong>铁路电力远动箱变 SVG 轴测降级视图</strong>（状态与点击选择保持同步）。</div>
        </div>
        <svg width="620" height="340" viewBox="0 0 620 340">
          <rect x="40" y="96" width="540" height="190" rx="4" fill="#213829" stroke="#16271c" strokeWidth="3" />
          <polygon points="24,96 60,68 596,68 580,96" fill="#cfd6de" />
          <rect x="56" y="112" width="150" height="158" rx="3" fill="#c8d0d8" />
          <text x="131" y="130" textAnchor="middle" fontSize="11" fontWeight="700" fill="#182026">一级贯通 低压室/ATS</text>
          <rect x="76" y="144" width="110" height="28" rx="2" fill="#0f172a" style={{ cursor: 'pointer' }} onClick={() => props.onSelectComponent('M_SIG')} />
          <text x="131" y="163" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="monospace" fill={(props.sim.values.M_SIG ?? 0) > 0 ? '#34d399' : '#f87171'}>
            信号 {props.sim.values.M_SIG ?? 0}V
          </text>
          <rect x="76" y="184" width="110" height="24" rx="3" fill={props.sim.rootFaultIds.has('ATS') ? '#dc4141' : '#15966b'} style={{ cursor: 'pointer' }} onClick={() => props.onSelectComponent('ATS')} />
          <text x="131" y="200" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">ATS={props.sim.values.ATS ?? 0}</text>

          <rect x="220" y="112" width="136" height="158" rx="3" fill="#aeb6bf" />
          <text x="288" y="130" textAnchor="middle" fontSize="11" fontWeight="700" fill="#182026">一级贯通 变压器室</text>
          <rect x="240" y="144" width="96" height="28" rx="2" fill="#0f172a" style={{ cursor: 'pointer' }} onClick={() => props.onSelectComponent('M_TR')} />
          <text x="288" y="163" textAnchor="middle" fontSize="13" fontWeight="700" fontFamily="monospace" fill={(props.sim.values.M_TR ?? 0) > 0 ? '#34d399' : '#f87171'}>
            主变 {props.sim.values.M_TR ?? 0}V
          </text>
          <rect x="244" y="190" width="88" height="46" rx="4" fill="#7c2d12" style={{ cursor: 'pointer' }} onClick={() => props.onSelectComponent('T1')} />
          <text x="288" y="217" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">T1={props.sim.values.T1 ?? 0}</text>

          <rect x="370" y="112" width="194" height="158" rx="3" fill="#c8d0d8" />
          <text x="467" y="130" textAnchor="middle" fontSize="11" fontWeight="700" fill="#182026">10kV高压环网室 (101/102/103)</text>
          <rect x="488" y="188" width="66" height="26" rx="3" fill={props.sim.rootFaultIds.has('FU103') ? '#dc4141' : '#15966b'} style={{ cursor: 'pointer' }} onClick={() => props.onSelectComponent('FU103')} />
          <text x="521" y="205" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">FU103={props.sim.values.FU103 ?? 0}</text>
        </svg>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden', background: '#c8daf0' }}>
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Responsive Top HUD: Camera Presets + Compartment Doors + Railway Inspection Tools */}
      <div className="cs-3d-top-hud">
        <div className="cs-3d-hud-group">
          {(
            [
              ['overview', '全景'],
              ['lv', props.compact ? '低压' : '低压/ATS室'],
              ['tr', props.compact ? '主变' : '变压器室'],
              ['hv', props.compact ? '高压' : '10kV高压室'],
            ] as [CameraPreset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="cs-btn sm"
              style={{ background: 'rgba(255,255,255,0.92)', padding: props.compact ? '0 6px' : undefined }}
              onClick={() => flyToPreset(key)}
            >
              {!props.compact && <Camera size={11} />}
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="cs-3d-hud-group">
          {(
            [
              ['LV', '低压门'],
              ['TR', '主变门'],
              ['HV', '高压门'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`cs-btn sm ${doorOpen[key] ? 'primary' : ''}`}
              style={{
                background: doorOpen[key] ? undefined : 'rgba(255,255,255,0.92)',
                padding: props.compact ? '0 5px' : undefined,
              }}
              onClick={() => {
                const nextOpen = !doorOpen[key];
                setDoorOpen((prev) => ({ ...prev, [key]: nextOpen }));
                props.onRecordEvent?.(`DOOR_${key}`, label, '打开柜门', `${nextOpen ? '打开' : '关闭'}${label}`);
              }}
            >
              {!props.compact && <DoorOpen size={11} />}
              <span>{props.compact ? label.slice(0, 2) : label}</span>
            </button>
          ))}

          {/* Railway Box Substation Safety & Inspection Tools (matching uploaded screenshot!) */}
          <button
            type="button"
            className={`cs-btn sm ${wearingGloves ? 'primary' : ''}`}
            style={{
              background: wearingGloves ? '#0e7251' : 'rgba(255,255,255,0.92)',
              borderColor: wearingGloves ? '#0e7251' : undefined,
              padding: props.compact ? '0 5px' : undefined,
            }}
            onClick={toggleGloves}
            title="佩戴高压绝缘手套（安全防护）"
          >
            <ShieldCheck size={12} />
            <span>{props.compact ? '手套' : '绝缘手套'}</span>
          </button>

          <button
            type="button"
            className={`cs-btn sm ${activeTool === 'electroscope' ? 'primary' : ''}`}
            style={{
              background: activeTool === 'electroscope' ? '#b45309' : 'rgba(255,255,255,0.92)',
              borderColor: activeTool === 'electroscope' ? '#b45309' : undefined,
              padding: props.compact ? '0 5px' : undefined,
            }}
            onClick={() => selectTool('electroscope')}
            title="10kV 高压验电器（用于核验高压室 101/102/103 柜带电状态）"
          >
            <Zap size={12} />
            <span>{props.compact ? '验电' : '验电器'}</span>
          </button>

          <button
            type="button"
            className={`cs-btn sm ${activeTool === 'multimeter' ? 'primary' : ''}`}
            style={{
              background: activeTool === 'multimeter' ? undefined : 'rgba(255,255,255,0.92)',
              padding: props.compact ? '0 5px' : undefined,
            }}
            onClick={() => selectTool('multimeter')}
            title="0.4kV 数字万用表（用于测量低压室与 ATS 进出线电压）"
          >
            <Gauge size={12} />
            <span>{props.compact ? '万用表' : '万用表'}</span>
          </button>

          <button
            type="button"
            className="cs-btn sm"
            style={{ background: 'rgba(255,255,255,0.92)', padding: '0 6px' }}
            onClick={() => flyToPreset('overview')}
            title="重置全景机位"
          >
            <RotateCcw size={11} />
          </button>
        </div>
      </div>

      {/* Low-interference Preview Disclaimer */}
      <div
        style={{
          position: 'absolute',
          left: 10,
          right: 10,
          bottom: 38,
          background: 'rgba(255,255,255,0.86)',
          border: '1px solid rgba(212,221,231,0.9)',
          borderRadius: 4,
          padding: '3px 9px',
          fontSize: 10.5,
          color: '#475569',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          pointerEvents: 'none',
          zIndex: 14,
        }}
      >
        <span>
          当前为配置预览（铁路电力远动箱变 · 左低压/ATS · 中主变 · 右10kV环网室），正式模型外观以最终软件为准。
        </span>
        {props.runtimeBannerText && (
          <strong style={{ color: '#a36200', whiteSpace: 'nowrap' }}>{props.runtimeBannerText}</strong>
        )}
      </div>

      {/* Bottom Readout Bar */}
      <div className="cs-3d-readout">
        {probeReadout ? (
          <>
            <Gauge size={13} style={{ color: probeReadout.warn ? '#fbbf24' : '#38bdf8' }} />
            <span className="mono" style={{ fontWeight: 700, color: probeReadout.warn ? '#fde68a' : '#34d399' }}>
              [{probeReadout.id}] {probeReadout.text}
            </span>
          </>
        ) : hoveredId ? (
          <>
            <span className="mono" style={{ fontWeight: 700 }}>{hoveredId}</span>
            <span>{hoveredId.startsWith('DOOR_') ? '点击开合舱室门' : compNameMap.get(hoveredId) ?? hoveredId}</span>
            {!hoveredId.startsWith('DOOR_') && (
              <span className="mono" style={{ color: (props.sim.values[hoveredId] ?? 0) > 0 ? '#34d399' : '#fbbf24' }}>
                当前: {props.sim.values[hoveredId] ?? 0}
              </span>
            )}
          </>
        ) : (
          <span style={{ opacity: 0.88 }}>
            {activeTool === 'electroscope'
              ? '10kV验电器已就绪：点击高压室 TP_HV / FU103 / HV_BUS 核验高压带电状态'
              : activeTool === 'multimeter'
              ? '万用表已就绪：点击低压室 TP_LV1 / TP_SIG / M_TR 测量 0.4kV 电压（禁测10kV）'
              : '左舱：低压/ATS/RTU · 中舱：10/0.4kV主变 · 右舱：10kV三面环网柜(101/102/103)'}
          </span>
        )}
      </div>
    </div>
  );
}
