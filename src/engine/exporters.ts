import type { FaultScenario, ProjectData, SimulationResult } from '../types/studio';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportFaultJSON(fault: FaultScenario) {
  triggerDownload(
    `fault-${fault.id}.json`,
    JSON.stringify(fault, null, 2),
    'application/json;charset=utf-8'
  );
}

export function exportSchematicSVG(
  project: ProjectData,
  sim: SimulationResult,
  activeScenarioLabel: string
) {
  const width = 1120;
  const height = 740;
  const nodeMap = new Map(project.components.map((c) => [c.id, c]));

  const edgesSvg = project.connections
    .map((e) => {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) return '';
      const x1 = a.position.x;
      const y1 = a.position.y + 24;
      const x2 = b.position.x;
      const y2 = b.position.y - 24;
      const midY = (y1 + y2) / 2;
      const active = sim.activeEdgeIds.has(e.id);
      const affected = sim.affectedEdgeIds.has(e.id);
      const stroke = active ? '#15966B' : '#8D9BAE';
      const d =
        Math.abs(x1 - x2) < 4
          ? `M ${x1} ${y1} L ${x2} ${y2}`
          : `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
      const overlay = affected
        ? `<path d="${d}" fill="none" stroke="#EA940C" stroke-width="2" stroke-dasharray="6 5" />`
        : '';
      return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${active ? 2.4 : 2}" />${overlay}`;
    })
    .join('\n');

  const nodesSvg = project.components
    .map((c) => {
      const val = sim.values[c.id] ?? 0;
      const isRoot = sim.rootFaultIds.has(c.id);
      const isAffected = sim.affectedIds.has(c.id);
      const stroke = isRoot
        ? '#DC4141'
        : isAffected
        ? '#EA940C'
        : val > 0
        ? '#15966B'
        : '#64748B';
      const fill = isRoot ? '#FEF2F2' : isAffected ? '#FFFBEB' : '#FFFFFF';
      const valText = c.unit ? `${val}${c.unit}` : `${val}`;
      return `
      <g transform="translate(${c.position.x - 56}, ${c.position.y - 24})">
        <rect width="112" height="48" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${isRoot ? 2.5 : 1.5}" />
        <text x="56" y="19" text-anchor="middle" font-family="Microsoft YaHei, sans-serif" font-size="11" font-weight="600" fill="#203247">${escapeXml(c.id)} ${escapeXml(c.shortName)}</text>
        <text x="56" y="36" text-anchor="middle" font-family="Consolas, monospace" font-size="11" fill="${stroke}">${valText}</text>
      </g>`;
    })
    .join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FAFBFD" />
  <text x="24" y="28" font-family="Microsoft YaHei, sans-serif" font-size="14" font-weight="700" fill="#153455">${escapeXml(project.projectName)} · 电气线路图（场景：${escapeXml(activeScenarioLabel)}）</text>
  ${edgesSvg}
  ${nodesSvg}
  <text x="24" y="720" font-family="Microsoft YaHei, sans-serif" font-size="11" fill="#64748B">TFramework Studio V2.0 · 教学演示拓扑（非真实工业求解器）</text>
</svg>`;

  triggerDownload(
    `schematic-${project.projectId}-${activeScenarioLabel}.svg`,
    svg,
    'image/svg+xml;charset=utf-8'
  );
}

function escapeXml(str: string) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
