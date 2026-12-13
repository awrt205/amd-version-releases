import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import './Usage3DChart.css';

export interface Usage3DLayer {
  id: string;
  label: string;
  color: string;
  values: number[];
}

export interface Usage3DPipelineSummary {
  inputTokens?: number;
  reasoningTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  callsCount?: number;
  avgSpeedTps?: number;
  contextLabel?: string;
}

export interface Usage3DChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  tooltipLabels?: string[];
  layers: Usage3DLayer[];
  formatValue: (value: number) => string;
  emptyLabel?: string;
  height?: number;
  pipelineSummary?: Usage3DPipelineSummary;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Vec2 {
  x: number;
  y: number;
  scale: number;
  depth: number;
}

interface FlowNode3D {
  id: string;
  title: string;
  subtitle: string;
  metric: string;
  details: Array<{ label: string; value: string }>;
  accent: string;
  pos: Vec3;
  width: number;
  height: number;
  hasOrbit?: boolean;
  tier: 'top' | 'mid' | 'bottom';
}

interface FlowEdge3D {
  from: string;
  to: string;
  color: string;
  curveLift: number;
  speed: number;
  electronCount: number;
}

interface ProjectedCardHit {
  node: FlowNode3D;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 99,
      parseInt(clean[1] + clean[1], 16) || 102,
      parseInt(clean[2] + clean[2], 16) || 241,
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 99,
      parseInt(clean.slice(2, 4), 16) || 102,
      parseInt(clean.slice(4, 6), 16) || 241,
    ];
  }
  return [99, 102, 241];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function project3D(
  p: Vec3,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  fov: number,
  camDist: number,
): Vec2 {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cpitch = Math.cos(pitch);
  const spitch = Math.sin(pitch);

  const x1 = p.x * cyaw - p.z * syaw;
  const z1 = p.x * syaw + p.z * cyaw;
  const y2 = p.y * cpitch - z1 * spitch;
  const z2 = p.y * spitch + z1 * cpitch;

  const dist = Math.max(2.2, camDist + z2);
  const scale = fov / dist;
  return {
    x: cx + x1 * scale,
    y: cy + y2 * scale,
    scale,
    depth: z2,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function sumValues(arr: number[] | undefined): number {
  if (!arr) return 0;
  let total = 0;
  for (const v of arr) {
    if (Number.isFinite(v) && v > 0) total += v;
  }
  return total;
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

export function Usage3DChart({
  title,
  subtitle,
  labels,
  tooltipLabels,
  layers,
  formatValue,
  emptyLabel = 'Chưa có dữ liệu để vẽ sơ đồ 3D',
  height = 410,
  pipelineSummary,
}: Usage3DChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hitsRef = useRef<ProjectedCardHit[]>([]);

  const [renderStyle, setRenderStyle] = useState<'electron' | 'bars'>('electron');
  const [yaw, setYaw] = useState<number>(-0.18);
  const [pitch, setPitch] = useState<number>(0.24);
  const [zoom, setZoom] = useState<number>(1.0);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(true);
  const [hoveredNode, setHoveredNode] = useState<{
    node: FlowNode3D;
    x: number;
    y: number;
  } | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
  }>({ active: false, startX: 0, startY: 0, startYaw: -0.18, startPitch: 0.24 });

  const stageMetrics = useMemo(() => {
    const findLayerSum = (keywords: string[]) => {
      const matched = layers.filter((l) => {
        const hay = `${l.id} ${l.label}`.toLowerCase();
        return keywords.some((k) => hay.includes(k));
      });
      return matched.reduce((acc, l) => acc + sumValues(l.values), 0);
    };

    const input =
      pipelineSummary?.inputTokens ??
      findLayerSum(['input', 'đầu vào', 'prompt', 'uncached']);
    const reasoning =
      pipelineSummary?.reasoningTokens ??
      findLayerSum(['reason', 'think', 'suy luận', 'thought']);
    const output =
      pipelineSummary?.outputTokens ??
      findLayerSum(['output', 'đầu ra', 'completion', 'response']);
    const cache =
      pipelineSummary?.cacheTokens ??
      findLayerSum(['cache', 'bộ đệm', 'cached']);

    const cacheRead = pipelineSummary?.cacheReadTokens ?? Math.round(cache * 0.86);
    const cacheWrite = pipelineSummary?.cacheWriteTokens ?? Math.max(0, cache - cacheRead);
    const total = Math.max(0, input + reasoning + output + cache);
    const totalPrompt = input + cache;
    const cacheHitPct =
      totalPrompt > 0 ? Math.min(99.9, (cacheRead / totalPrompt) * 100) : 0;
    const totalGen = reasoning + output;
    const reasoningSharePct =
      totalGen > 0 ? Math.min(100, (reasoning / totalGen) * 100) : 0;
    const pctOfTotal = (v: number) =>
      total > 0 ? `${((v / total) * 100).toFixed(1)}%` : '0%';

    // Top 4 models / buckets for bottom 3D tier
    const bucketTotals = labels.map((lbl, idx) => {
      let sum = 0;
      let cacheVal = 0;
      for (const l of layers) {
        const v = l.values[idx] || 0;
        sum += v;
        const hay = `${l.id} ${l.label}`.toLowerCase();
        if (hay.includes('cache') || hay.includes('đệm')) cacheVal += v;
      }
      return {
        label: tooltipLabels?.[idx] || lbl,
        shortLabel: lbl,
        total: sum,
        cacheVal,
      };
    });

    const topBuckets = [...bucketTotals]
      .filter((b) => b.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);

    return {
      input,
      reasoning,
      output,
      cache,
      cacheRead,
      cacheWrite,
      total,
      cacheHitPct,
      reasoningSharePct,
      pctOfTotal,
      callsCount: pipelineSummary?.callsCount ?? labels.length,
      avgSpeedTps: pipelineSummary?.avgSpeedTps ?? 0,
      topBuckets,
    };
  }, [layers, labels, tooltipLabels, pipelineSummary]);

  const hasData = stageMetrics.total > 0 || layers.some((l) => sumValues(l.values) > 0);

  const { nodes, edges } = useMemo(() => {
    const m = stageMetrics;
    const pctInput = m.pctOfTotal(m.input);
    const pctCache = m.pctOfTotal(m.cache);
    const pctReasoning = m.pctOfTotal(m.reasoning);
    const pctOutput = m.pctOfTotal(m.output);

    const list: FlowNode3D[] = [
      {
        id: 'core',
        title: 'Antigravity LLM Core',
        subtitle: 'Lõi điều phối luồng Token',
        metric: `${formatValue(m.total)} tổng · ${m.callsCount} mục`,
        details: [
          { label: 'Tổng lưu lượng Token', value: formatValue(m.total) },
          { label: 'Tiết kiệm qua Cache', value: `-${m.cacheHitPct.toFixed(1)}% ngữ cảnh` },
          { label: 'Số phiên / bước thống kê', value: String(m.callsCount) },
        ],
        accent: '#a78bfa',
        pos: { x: 0.0, y: -2.55, z: -0.5 },
        width: 228,
        height: 74,
        hasOrbit: true,
        tier: 'top',
      },
      {
        id: 'cache',
        title: 'Bộ đệm (Cache)',
        subtitle: 'Tái sử dụng ngữ cảnh tức thì',
        metric: `${formatValue(m.cache)} · Hit ${m.cacheHitPct.toFixed(1)}%`,
        details: [
          { label: 'Tổng Token Bộ đệm', value: `${formatValue(m.cache)} (${pctCache})` },
          { label: 'Cache Đọc (Hit)', value: formatValue(m.cacheRead) },
          { label: 'Cache Ghi (Write)', value: formatValue(m.cacheWrite) },
          { label: 'Hiệu suất Cache Hit', value: `${m.cacheHitPct.toFixed(1)}%` },
        ],
        accent: '#10b981',
        pos: { x: -3.2, y: -1.45, z: 0.55 },
        width: 196,
        height: 68,
        tier: 'mid',
      },
      {
        id: 'input',
        title: 'Đầu vào (Input)',
        subtitle: 'Prompt & Ngữ cảnh thực',
        metric: `${formatValue(m.input)} · ${pctInput}`,
        details: [
          { label: 'Token Đầu vào thực', value: `${formatValue(m.input)} (${pctInput})` },
          { label: 'Tổng ngữ cảnh nạp', value: formatValue(m.input + m.cache) },
          { label: 'Trung bình / mục', value: formatValue(m.callsCount ? m.input / m.callsCount : 0) },
        ],
        accent: '#38bdf8',
        pos: { x: 0.3, y: -0.45, z: 0.35 },
        width: 214,
        height: 70,
        hasOrbit: true,
        tier: 'mid',
      },
      {
        id: 'reasoning',
        title: 'Suy luận (Reasoning)',
        subtitle: 'Chuỗi tư duy & lập kế hoạch',
        metric: `${formatValue(m.reasoning)} · ${m.reasoningSharePct.toFixed(0)}% sinh`,
        details: [
          { label: 'Token Suy luận', value: `${formatValue(m.reasoning)} (${pctReasoning})` },
          { label: 'Tỷ trọng trong phần sinh', value: `${m.reasoningSharePct.toFixed(1)}%` },
          { label: 'Gửi sang Đầu ra', value: formatValue(m.output) },
        ],
        accent: '#c084fc',
        pos: { x: -2.25, y: 0.95, z: 0.85 },
        width: 210,
        height: 70,
        hasOrbit: true,
        tier: 'mid',
      },
      {
        id: 'output',
        title: 'Đầu ra (Output)',
        subtitle: 'Phản hồi & Mã nguồn hoàn chỉnh',
        metric: `${formatValue(m.output)} · ${pctOutput}`,
        details: [
          { label: 'Token Đầu ra', value: `${formatValue(m.output)} (${pctOutput})` },
          { label: 'Tổng sinh (Suy luận + Đầu ra)', value: formatValue(m.reasoning + m.output) },
          ...(m.avgSpeedTps > 0
            ? [{ label: 'Tốc độ trung bình', value: `${m.avgSpeedTps.toFixed(1)} tok/s` }]
            : []),
        ],
        accent: '#f59e0b',
        pos: { x: 2.95, y: 1.05, z: 0.7 },
        width: 206,
        height: 70,
        tier: 'mid',
      },
    ];

    const bottomCoords: Vec3[] = [
      { x: -3.9, y: 2.6, z: 1.55 },
      { x: -1.35, y: 2.75, z: 1.75 },
      { x: 1.35, y: 2.75, z: 1.75 },
      { x: 3.9, y: 2.6, z: 1.55 },
    ];
    const bottomAccents = ['#38bdf8', '#818cf8', '#22d3ee', '#10b981'];

    const bottomItems =
      m.topBuckets.length > 0
        ? m.topBuckets
        : [
            { label: 'Phân tích Prompt', shortLabel: 'Prompt', total: m.input, cacheVal: 0 },
            { label: 'Tối ưu Bộ đệm', shortLabel: 'Cache', total: m.cache, cacheVal: m.cache },
            { label: 'Chuỗi Suy luận', shortLabel: 'Thinking', total: m.reasoning, cacheVal: 0 },
            { label: 'Kết quả Đầu ra', shortLabel: 'Response', total: m.output, cacheVal: 0 },
          ];

    bottomItems.slice(0, 4).forEach((b, idx) => {
      const share = m.total > 0 ? `${((b.total / m.total) * 100).toFixed(1)}%` : '0%';
      list.push({
        id: `sub-${idx}`,
        title: truncateText(b.shortLabel, 22),
        subtitle: truncateText(b.label, 28),
        metric: `${formatValue(b.total)} · ${share}`,
        details: [
          { label: 'Mục chi tiết', value: b.label },
          { label: 'Tổng Token', value: `${formatValue(b.total)} (${share})` },
          ...(b.cacheVal > 0 ? [{ label: 'Trong đó Cache', value: formatValue(b.cacheVal) }] : []),
        ],
        accent: bottomAccents[idx % bottomAccents.length],
        pos: bottomCoords[idx],
        width: 164,
        height: 58,
        tier: 'bottom',
      });
    });

    const edgeList: FlowEdge3D[] = [
      { from: 'cache', to: 'core', color: '#10b981', curveLift: -0.55, speed: 0.42, electronCount: 3 },
      { from: 'core', to: 'input', color: '#a78bfa', curveLift: -0.35, speed: 0.48, electronCount: 3 },
      { from: 'cache', to: 'input', color: '#34d399', curveLift: -0.25, speed: 0.36, electronCount: 2 },
      { from: 'input', to: 'reasoning', color: '#38bdf8', curveLift: -0.3, speed: 0.55, electronCount: 4 },
      { from: 'input', to: 'output', color: '#22d3ee', curveLift: -0.45, speed: 0.46, electronCount: 3 },
      { from: 'reasoning', to: 'output', color: '#c084fc', curveLift: 0.35, speed: 0.52, electronCount: 3 },
      { from: 'reasoning', to: 'sub-0', color: '#38bdf8', curveLift: 0.25, speed: 0.34, electronCount: 2 },
      { from: 'reasoning', to: 'sub-1', color: '#818cf8', curveLift: 0.25, speed: 0.38, electronCount: 2 },
      { from: 'output', to: 'sub-2', color: '#f59e0b', curveLift: 0.25, speed: 0.38, electronCount: 2 },
      { from: 'output', to: 'sub-3', color: '#10b981', curveLift: 0.25, speed: 0.34, electronCount: 2 },
    ];

    return { nodes: list, edges: edgeList };
  }, [stageMetrics, formatValue]);

  const drawFrame = useCallback(
    (timeSec: number, curYaw: number, curPitch: number) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const cssW = Math.max(360, container.clientWidth);
      const cssH = height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Deep space obsidian gradient background
      const bgGrad = ctx.createRadialGradient(
        cssW * 0.52,
        cssH * 0.38,
        24,
        cssW * 0.5,
        cssH * 0.5,
        Math.max(cssW, cssH) * 0.85,
      );
      bgGrad.addColorStop(0, '#0f172a');
      bgGrad.addColorStop(0.55, '#090e1c');
      bgGrad.addColorStop(1, '#050811');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      const cx = cssW * 0.5;
      const cy = cssH * 0.48;
      const fov = Math.min(cssW, cssH) * 1.15 * zoom;
      const camDist = 9.2;

      // 2. Subtle 3D perspective floor grid (just like reference image)
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.065)';
      ctx.lineWidth = 1;
      const floorY = 3.45;
      for (let gx = -6; gx <= 6; gx += 1) {
        const a = project3D({ x: gx, y: floorY, z: -4 }, curYaw, curPitch, cx, cy, fov, camDist);
        const b = project3D({ x: gx, y: floorY, z: 4.5 }, curYaw, curPitch, cx, cy, fov, camDist);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gz = -4; gz <= 4; gz += 1) {
        const a = project3D({ x: -6, y: floorY, z: gz }, curYaw, curPitch, cx, cy, fov, camDist);
        const b = project3D({ x: 6, y: floorY, z: gz }, curYaw, curPitch, cx, cy, fov, camDist);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      if (renderStyle === 'bars') {
        // Compact 3D bar view fallback if user switches to Cột 3D
        const maxVal = Math.max(
          1,
          ...layers.flatMap((l) => l.values.filter((v) => Number.isFinite(v))),
        );
        const countX = Math.min(labels.length, 16);
        const stepX = 7.4 / Math.max(1, countX);
        layers.forEach((layer, zi) => {
          const z = (zi - (layers.length - 1) / 2) * 1.25;
          for (let xi = 0; xi < countX; xi++) {
            const val = layer.values[xi] || 0;
            const hNorm = Math.max(0.08, (val / maxVal) * 3.4);
            const x = -3.7 + (xi + 0.5) * stepX;
            const pBot = project3D({ x, y: 2.3, z }, curYaw, curPitch, cx, cy, fov, camDist);
            const pTop = project3D({ x, y: 2.3 - hNorm, z }, curYaw, curPitch, cx, cy, fov, camDist);
            const barW = Math.max(6, stepX * pBot.scale * 0.42);
            const grad = ctx.createLinearGradient(pTop.x, pTop.y, pBot.x, pBot.y);
            grad.addColorStop(0, rgba(layer.color, 0.95));
            grad.addColorStop(1, rgba(layer.color, 0.25));
            ctx.fillStyle = grad;
            drawRoundedRect(ctx, pTop.x - barW / 2, pTop.y, barW, Math.max(3, pBot.y - pTop.y), 4);
            ctx.fill();
          }
        });
        hitsRef.current = [];
        ctx.restore();
        return;
      }

      // 3. Project all 3D nodes with gentle organic float
      const nodeMap = new Map<string, { node: FlowNode3D; p: Vec2; floatPos: Vec3 }>();
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const floatY = Math.sin(timeSec * 1.3 + i * 1.1) * 0.06;
        const floatPos = { x: node.pos.x, y: node.pos.y + floatY, z: node.pos.z };
        const p = project3D(floatPos, curYaw, curPitch, cx, cy, fov, camDist);
        nodeMap.set(node.id, { node, p, floatPos });
      }

      // 4. Draw glowing curved 3D Bézier conduits + animated Electron pulses
      for (let ei = 0; ei < edges.length; ei++) {
        const edge = edges[ei];
        const aObj = nodeMap.get(edge.from);
        const bObj = nodeMap.get(edge.to);
        if (!aObj || !bObj) continue;

        const mid3D: Vec3 = {
          x: (aObj.floatPos.x + bObj.floatPos.x) * 0.5,
          y: (aObj.floatPos.y + bObj.floatPos.y) * 0.5 + edge.curveLift,
          z: (aObj.floatPos.z + bObj.floatPos.z) * 0.5 - 0.3,
        };
        const pMid = project3D(mid3D, curYaw, curPitch, cx, cy, fov, camDist);
        const p0 = aObj.p;
        const p2 = bObj.p;

        // Soft outer conduit glow
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(pMid.x, pMid.y, p2.x, p2.y);
        ctx.strokeStyle = rgba(edge.color, 0.16);
        ctx.lineWidth = 5;
        ctx.stroke();

        // Crisp inner wire
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(pMid.x, pMid.y, p2.x, p2.y);
        ctx.strokeStyle = rgba(edge.color, 0.52);
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Animated glowing electrons with comet trail along the quadratic Bézier curve
        const evalQuad = (t: number) => {
          const mt = 1 - t;
          return {
            x: mt * mt * p0.x + 2 * mt * t * pMid.x + t * t * p2.x,
            y: mt * mt * p0.y + 2 * mt * t * pMid.y + t * t * p2.y,
          };
        };

        for (let k = 0; k < edge.electronCount; k++) {
          const t = (timeSec * edge.speed + k / edge.electronCount + ei * 0.17) % 1;
          const head = evalQuad(t);

          // Glowing comet tail (5 segments)
          for (let s = 1; s <= 5; s++) {
            const tt = Math.max(0, t - s * 0.022);
            const pt = evalQuad(tt);
            const alpha = (1 - s / 6) * 0.55;
            const rad = (1 - s / 7) * 5.2;
            const g = ctx.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, rad * 2.2);
            g.addColorStop(0, rgba(edge.color, alpha));
            g.addColorStop(1, rgba(edge.color, 0));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, rad * 2.2, 0, Math.PI * 2);
            ctx.fill();
          }

          // Bright white-hot electron core + neon bloom
          const halo = ctx.createRadialGradient(head.x, head.y, 0.5, head.x, head.y, 15);
          halo.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
          halo.addColorStop(0.28, rgba(edge.color, 0.9));
          halo.addColorStop(0.6, rgba(edge.color, 0.35));
          halo.addColorStop(1, rgba(edge.color, 0));
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(head.x, head.y, 15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 5. Depth-sort 3D glassmorphic cards (back to front)
      const sorted = Array.from(nodeMap.values()).sort((a, b) => b.p.depth - a.p.depth);
      const nextHits: ProjectedCardHit[] = [];

      for (const item of sorted) {
        const { node, p } = item;
        const depthFactor = Math.max(0.68, Math.min(1.18, p.scale / (fov / camDist)));
        const w = node.width * depthFactor;
        const h = node.height * depthFactor;
        const x = p.x - w / 2;
        const y = p.y - h / 2;
        const isSelected = selectedNodeId === node.id;
        const isBottom = node.tier === 'bottom';
        const baseAlpha = isBottom ? 0.78 : 0.95;

        // Animated 3D orbital ring + orbiting electron around hero nodes
        if (node.hasOrbit) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.sin(timeSec * 0.4 + p.x * 0.01) * 0.06);
          const rx = w * 0.64;
          const ry = h * 0.68;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.strokeStyle = rgba(node.accent, 0.28);
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Orbiting electron dot on ring
          const ang = timeSec * 1.15 + (node.id === 'core' ? 0 : 2.1);
          const ox = Math.cos(ang) * rx;
          const oy = Math.sin(ang) * ry;
          const og = ctx.createRadialGradient(ox, oy, 0.5, ox, oy, 9);
          og.addColorStop(0, '#ffffff');
          og.addColorStop(0.4, rgba(node.accent, 0.85));
          og.addColorStop(1, rgba(node.accent, 0));
          ctx.fillStyle = og;
          ctx.beginPath();
          ctx.arc(ox, oy, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Card drop glow
        ctx.save();
        ctx.shadowColor = rgba(node.accent, isSelected ? 0.55 : 0.28);
        ctx.shadowBlur = isSelected ? 26 : 16;

        // Glassmorphic card body
        drawRoundedRect(ctx, x, y, w, h, 12 * depthFactor);
        const cardGrad = ctx.createLinearGradient(x, y, x + w, y + h);
        cardGrad.addColorStop(0, `rgba(17, 24, 39, ${baseAlpha})`);
        cardGrad.addColorStop(1, `rgba(10, 15, 28, ${baseAlpha})`);
        ctx.fillStyle = cardGrad;
        ctx.fill();

        // Neon border
        ctx.shadowBlur = 0;
        ctx.lineWidth = isSelected ? 1.8 : 1.1;
        ctx.strokeStyle = rgba(node.accent, isSelected ? 0.95 : isBottom ? 0.34 : 0.62);
        ctx.stroke();

        // Glowing left vertical accent bar (signature element from reference image)
        const barH = h - 18 * depthFactor;
        const barX = x + 7 * depthFactor;
        const barY = y + 9 * depthFactor;
        drawRoundedRect(ctx, barX, barY, 3.2 * depthFactor, barH, 2);
        ctx.fillStyle = node.accent;
        ctx.fill();

        // Text inside card
        const tx = x + 17 * depthFactor;
        const maxTextW = w - 24 * depthFactor;

        ctx.fillStyle = isBottom ? 'rgba(226, 232, 240, 0.88)' : '#f8fafc';
        ctx.font = `700 ${Math.round((isBottom ? 11.5 : 13) * depthFactor)}px "Inter", "Segoe UI", sans-serif`;
        ctx.fillText(node.title, tx, y + (isBottom ? 20 : 22) * depthFactor, maxTextW);

        ctx.fillStyle = 'rgba(148, 163, 184, 0.86)';
        ctx.font = `500 ${Math.round((isBottom ? 9.8 : 10.8) * depthFactor)}px "Inter", "Segoe UI", sans-serif`;
        ctx.fillText(node.subtitle, tx, y + (isBottom ? 34 : 38) * depthFactor, maxTextW);

        ctx.fillStyle = node.accent;
        ctx.font = `700 ${Math.round((isBottom ? 10.5 : 11.5) * depthFactor)}px "JetBrains Mono", Consolas, monospace`;
        ctx.fillText(node.metric, tx, y + (isBottom ? 49 : 56) * depthFactor, maxTextW);

        ctx.restore();
        nextHits.push({ node, x, y, w, h, depth: p.depth });
      }

      hitsRef.current = nextHits;
      ctx.restore();
    },
    [height, layers, labels, nodes, edges, renderStyle, selectedNodeId, zoom],
  );

  useEffect(() => {
    let rafId = 0;
    let curYaw = yaw;
    let startTs = performance.now();

    const tick = (now: number) => {
      const timeSec = (now - startTs) / 1000;
      if (autoOrbit && !dragRef.current.active) {
        curYaw = yaw + Math.sin(timeSec * 0.32) * 0.14;
      } else {
        curYaw = yaw;
      }
      drawFrame(timeSec, curYaw, pitch);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoOrbit, drawFrame, pitch, yaw]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startYaw: yaw,
      startPitch: pitch,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setYaw(dragRef.current.startYaw + dx * 0.0065);
      setPitch(Math.max(-0.45, Math.min(0.65, dragRef.current.startPitch + dy * 0.0055)));
      setHoveredNode(null);
      return;
    }

    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hits = hitsRef.current;
    let found: FlowNode3D | null = null;
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h) {
        found = h.node;
        break;
      }
    }
    if (found) {
      setHoveredNode({ node: found, x: mx, y: my });
    } else {
      setHoveredNode(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const moved =
      Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 5;
    dragRef.current.active = false;
    if (!moved && hoveredNode) {
      setSelectedNodeId((prev) =>
        prev === hoveredNode.node.id ? null : hoveredNode.node.id,
      );
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setZoom((z) => Math.max(0.7, Math.min(1.55, z + (e.deltaY < 0 ? 0.08 : -0.08))));
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  return (
    <div className="usage-3d-card">
      <div className="usage-3d-head">
        <div className="usage-3d-title-block">
          <h3 className="usage-3d-title">
            <Sparkles size={15} />
            <span>{title}</span>
          </h3>
          {subtitle && <span className="usage-3d-subtitle">{subtitle}</span>}
        </div>
        <div className="usage-3d-controls">
          <button
            type="button"
            className={`usage-3d-ctrl-btn${renderStyle === 'electron' ? ' active' : ''}`}
            onClick={() => setRenderStyle('electron')}
          >
            <Cpu size={12} />
            <span>Luồng Electron 3D</span>
          </button>
          <button
            type="button"
            className={`usage-3d-ctrl-btn${renderStyle === 'bars' ? ' active' : ''}`}
            onClick={() => setRenderStyle('bars')}
          >
            <Box size={12} />
            <span>Cột 3D</span>
          </button>
          <button
            type="button"
            className={`usage-3d-ctrl-btn${autoOrbit ? ' active' : ''}`}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? <Pause size={12} /> : <Play size={12} />}
            <span>{autoOrbit ? 'Dừng xoay' : 'Tự xoay'}</span>
          </button>
          <button
            type="button"
            className="usage-3d-ctrl-btn"
            onClick={() => setZoom((z) => Math.min(1.55, z + 0.12))}
            title="Phóng to"
          >
            <ZoomIn size={12} />
          </button>
          <button
            type="button"
            className="usage-3d-ctrl-btn"
            onClick={() => setZoom((z) => Math.max(0.7, z - 0.12))}
            title="Thu nhỏ"
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            className="usage-3d-ctrl-btn"
            onClick={() => {
              setYaw(-0.18);
              setPitch(0.24);
              setZoom(1.0);
              setSelectedNodeId(null);
            }}
            title="Đặt lại góc nhìn"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* Detailed 4-Stage Summary Strip */}
      <div className="usage-3d-pipeline-strip">
        <div className="usage-3d-stage-pill" style={{ borderColor: 'rgba(56, 189, 248, 0.35)' }}>
          <span className="usage-3d-dot" style={{ background: '#38bdf8' }} />
          <span className="usage-3d-stage-lbl">Đầu vào:</span>
          <strong>{formatValue(stageMetrics.input)}</strong>
          <em>{stageMetrics.pctOfTotal(stageMetrics.input)}</em>
        </div>
        <div className="usage-3d-stage-pill" style={{ borderColor: 'rgba(192, 132, 252, 0.35)' }}>
          <span className="usage-3d-dot" style={{ background: '#c084fc' }} />
          <span className="usage-3d-stage-lbl">Suy luận:</span>
          <strong>{formatValue(stageMetrics.reasoning)}</strong>
          <em>{stageMetrics.pctOfTotal(stageMetrics.reasoning)}</em>
        </div>
        <div className="usage-3d-stage-pill" style={{ borderColor: 'rgba(245, 158, 11, 0.35)' }}>
          <span className="usage-3d-dot" style={{ background: '#f59e0b' }} />
          <span className="usage-3d-stage-lbl">Đầu ra:</span>
          <strong>{formatValue(stageMetrics.output)}</strong>
          <em>{stageMetrics.pctOfTotal(stageMetrics.output)}</em>
        </div>
        <div className="usage-3d-stage-pill" style={{ borderColor: 'rgba(16, 185, 129, 0.35)' }}>
          <span className="usage-3d-dot" style={{ background: '#10b981' }} />
          <span className="usage-3d-stage-lbl">Bộ đệm (Cache):</span>
          <strong>{formatValue(stageMetrics.cache)}</strong>
          <em>Hit {stageMetrics.cacheHitPct.toFixed(1)}%</em>
        </div>
        <span className="usage-3d-drag-hint">Kéo chuột xoay 3D · Bấm Node xem chi tiết</span>
      </div>

      <div
        ref={containerRef}
        className="usage-3d-stage"
        style={{ height }}
      >
        {!hasData ? (
          <div className="usage-3d-empty">{emptyLabel}</div>
        ) : (
          <canvas
            ref={canvasRef}
            className="usage-3d-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              dragRef.current.active = false;
              setHoveredNode(null);
            }}
            onWheel={handleWheel}
          />
        )}

        {hoveredNode && (
          <div
            className="usage-3d-tooltip"
            style={{
              left: Math.min(
                (containerRef.current?.clientWidth ?? 600) - 240,
                Math.max(12, hoveredNode.x + 14),
              ),
              top: Math.max(12, Math.min(height - 135, hoveredNode.y - 12)),
            }}
          >
            <div className="usage-3d-tt-head" style={{ color: hoveredNode.node.accent }}>
              {hoveredNode.node.title}
            </div>
            {hoveredNode.node.details.map((row) => (
              <div key={row.label} className="usage-3d-tt-row">
                <span className="usage-3d-tt-name">{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>
        )}

        {selectedNode && (
          <div className="usage-3d-selected-hud">
            <div className="usage-3d-tt-head" style={{ color: selectedNode.accent }}>
              {selectedNode.title} — {selectedNode.subtitle}
            </div>
            <div className="usage-3d-selected-grid">
              {selectedNode.details.map((row) => (
                <div key={row.label} className="usage-3d-tt-row">
                  <span>{row.label}</span>
                  <strong>{row.value}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
