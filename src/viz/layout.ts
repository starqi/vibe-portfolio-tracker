import type { CanvasNodeLayout, PortfolioSnapshot } from '../types';

export const CANVAS_PADDING = 16;
const CARD_ASPECT_RATIO = 4 / 3;
const TARGET_AREA_COVERAGE = 0.3;
const MAX_CARD_WIDTH = 280;
const MAX_CARD_HEIGHT = 210;
const DEFAULT_MIN_CARD_WIDTH = 76;
const DEFAULT_MIN_CARD_HEIGHT = 57;
const COMPACT_MIN_CARD_WIDTH = 62;
const COMPACT_MIN_CARD_HEIGHT = 46;
const LAYOUT_GAP = 16;

export type VizItemKind = 'manual' | 'holding';

export interface VizItem {
  itemId: string;
  label: string;
  kind: VizItemKind;
  isShort: boolean;
  shortSharesText?: string;
  usdValue: number;
  percentage: number;
  areaPercentage: number;
}

export interface ExtractedVizItems {
  items: VizItem[];
  hiddenBrokenCount: number;
}

export interface RectSize {
  width: number;
  height: number;
}

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function formatShortSharesNote(
  cadShares: number,
  usdShares: number,
): string | undefined {
  if (cadShares !== 0 && usdShares !== 0) {
    return `${cadShares} CAD, ${usdShares} USD`;
  }
  const active = usdShares !== 0 ? usdShares : cadShares;
  if (active === 0) return undefined;
  const abs = Math.abs(active);
  return `${abs} ${abs === 1 ? 'share' : 'shares'} owed`;
}

/**
 * Extracts strictly non-broken items for visualization:
 * - Section 0 manual/cash rows: 1 item per row with non-empty Title and non-zero
 *   totalUsdMarket. Untitled rows with non-zero value count as broken/hidden.
 * - Section 1 holdings: 1 item per row (CAD + USD combined), requires at least one ticker,
 *   non-zero totalUsdMarket (negative values are valid short positions), and every
 *   side with non-zero shares must have a non-null price.
 *   Label prefers USD ticker, falling back to CAD ticker.
 * - Card areas scale by |usdValue| (gross magnitude); displayed percentages reflect
 *   signed net weights across visible items (falling back to signed gross if net <= 0).
 */
export function extractVizItems(snapshot: PortfolioSnapshot): ExtractedVizItems {
  const rawItems: Array<{
    itemId: string;
    label: string;
    kind: VizItemKind;
    isShort: boolean;
    shortSharesText?: string;
    usdValue: number;
  }> = [];

  let hiddenBrokenCount = 0;

  for (const cashRow of snapshot.cashRows) {
    const title = cashRow.title.trim();
    const hasValidMarket =
      Number.isFinite(cashRow.totalUsdMarket) && cashRow.totalUsdMarket !== 0;

    if (title === '') {
      if (hasValidMarket) {
        hiddenBrokenCount += 1;
      }
      continue;
    }

    if (!hasValidMarket) {
      continue;
    }

    rawItems.push({
      itemId: cashRow.id,
      label: title,
      kind: 'manual',
      isShort: cashRow.totalUsdMarket < 0,
      usdValue: cashRow.totalUsdMarket,
    });
  }

  for (const row of snapshot.rows) {
    const cadTicker = row.cadTicker.trim();
    const usdTicker = row.usdTicker.trim();
    const hasTicker = cadTicker !== '' || usdTicker !== '';
    const hasCadShares = row.cadShares !== 0;
    const hasUsdShares = row.usdShares !== 0;
    const hasAnyShares = hasCadShares || hasUsdShares;

    if (!hasTicker) {
      if (hasAnyShares) {
        hiddenBrokenCount += 1;
      }
      continue;
    }

    const cadMissingPrice = hasCadShares && row.cadPrice === null;
    const usdMissingPrice = hasUsdShares && row.usdPrice === null;

    if (
      cadMissingPrice ||
      usdMissingPrice ||
      !Number.isFinite(row.totalUsdMarket) ||
      row.totalUsdMarket === 0
    ) {
      hiddenBrokenCount += 1;
      continue;
    }

    const label = usdTicker !== '' ? usdTicker : cadTicker;
    const isShort = row.totalUsdMarket < 0;
    rawItems.push({
      itemId: row.id,
      label,
      kind: 'holding',
      isShort,
      shortSharesText: isShort
        ? formatShortSharesNote(row.cadShares, row.usdShares)
        : undefined,
      usdValue: row.totalUsdMarket,
    });
  }

  const totalNetVisibleUsd = rawItems.reduce((sum, item) => sum + item.usdValue, 0);
  const totalAbsVisibleUsd = rawItems.reduce(
    (sum, item) => sum + Math.abs(item.usdValue),
    0,
  );
  const pctDenominator =
    totalNetVisibleUsd > 0 ? totalNetVisibleUsd : totalAbsVisibleUsd;

  const items: VizItem[] = rawItems
    .map((item) => ({
      ...item,
      percentage: pctDenominator > 0 ? (item.usdValue / pctDenominator) * 100 : 0,
      areaPercentage:
        totalAbsVisibleUsd > 0
          ? (Math.abs(item.usdValue) / totalAbsVisibleUsd) * 100
          : 0,
    }))
    .sort((a, b) => {
      const absDiff = Math.abs(b.usdValue) - Math.abs(a.usdValue);
      if (absDiff !== 0) return absDiff;
      if (b.usdValue !== a.usdValue) return b.usdValue - a.usdValue;
      const byLabel = a.label.localeCompare(b.label);
      if (byLabel !== 0) return byLabel;
      return a.itemId.localeCompare(b.itemId);
    });

  return { items, hiddenBrokenCount };
}

/**
 * Computes area-proportional (~4:3) rounded-rect dimensions calibrated to the bounded viewport.
 * Preserves relative area ratios when capping the largest item, and enforces a readable floor.
 */
export function computeRectSizes(
  items: VizItem[],
  canvasWidth: number,
  canvasHeight: number,
): Map<string, RectSize> {
  const sizes = new Map<string, RectSize>();
  if (items.length === 0) return sizes;

  const cw = Math.max(canvasWidth, 320);
  const ch = Math.max(canvasHeight, 220);
  const canvasArea = cw * ch;

  const usableW = Math.max(COMPACT_MIN_CARD_WIDTH, cw - CANVAS_PADDING * 2);
  const usableH = Math.max(COMPACT_MIN_CARD_HEIGHT, ch - CANVAS_PADDING * 2);
  const maxW = Math.min(cw * 0.34, MAX_CARD_WIDTH, usableW);
  const maxH = Math.min(ch * 0.42, MAX_CARD_HEIGHT, usableH);

  const idealTotalArea = canvasArea * TARGET_AREA_COVERAGE;

  const rawDims = items.map((item) => {
    const area = idealTotalArea * (Math.max(item.areaPercentage, 0) / 100);
    const width = Math.sqrt(area * CARD_ASPECT_RATIO);
    const height = Math.sqrt(area / CARD_ASPECT_RATIO);
    return { itemId: item.itemId, width, height };
  });

  let peakW = 0;
  let peakH = 0;
  for (const dim of rawDims) {
    if (dim.width > peakW) peakW = dim.width;
    if (dim.height > peakH) peakH = dim.height;
  }

  let scale = 1;
  if (peakW > maxW && peakW > 0) {
    scale = Math.min(scale, maxW / peakW);
  }
  if (peakH > maxH && peakH > 0) {
    scale = Math.min(scale, maxH / peakH);
  }

  const defaultFloorArea = items.length * DEFAULT_MIN_CARD_WIDTH * DEFAULT_MIN_CARD_HEIGHT;
  const useCompactFloor = defaultFloorArea > canvasArea * 0.55;
  const minW = Math.min(
    useCompactFloor ? COMPACT_MIN_CARD_WIDTH : DEFAULT_MIN_CARD_WIDTH,
    usableW,
  );
  const minH = Math.min(
    useCompactFloor ? COMPACT_MIN_CARD_HEIGHT : DEFAULT_MIN_CARD_HEIGHT,
    usableH,
  );

  for (const dim of rawDims) {
    const width = Math.round(clamp(dim.width * scale, minW, usableW));
    const height = Math.round(clamp(dim.height * scale, minH, usableH));
    sizes.set(dim.itemId, { width, height });
  }

  return sizes;
}

export function clampPixelCenter(
  cx: number,
  cy: number,
  size: RectSize,
  canvasWidth: number,
  canvasHeight: number,
): { cx: number; cy: number } {
  const minCx = CANVAS_PADDING + size.width / 2;
  const maxCx = canvasWidth - CANVAS_PADDING - size.width / 2;
  const minCy = CANVAS_PADDING + size.height / 2;
  const maxCy = canvasHeight - CANVAS_PADDING - size.height / 2;

  const clampedCx = minCx >= maxCx ? canvasWidth / 2 : clamp(cx, minCx, maxCx);
  const clampedCy = minCy >= maxCy ? canvasHeight / 2 : clamp(cy, minCy, maxCy);

  return { cx: clampedCx, cy: clampedCy };
}

export function normalizedToRectBox(
  x: number,
  y: number,
  size: RectSize,
  canvasWidth: number,
  canvasHeight: number,
): RectBox {
  const { cx, cy } = clampPixelCenter(
    x * canvasWidth,
    y * canvasHeight,
    size,
    canvasWidth,
    canvasHeight,
  );
  return {
    left: cx - size.width / 2,
    top: cy - size.height / 2,
    width: size.width,
    height: size.height,
    cx,
    cy,
  };
}

export function pixelCenterToNormalized(
  cx: number,
  cy: number,
  size: RectSize,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const clamped = clampPixelCenter(cx, cy, size, canvasWidth, canvasHeight);
  const safeW = canvasWidth > 0 ? canvasWidth : 1;
  const safeH = canvasHeight > 0 ? canvasHeight : 1;
  return {
    x: clamp(clamped.cx / safeW, 0, 1),
    y: clamp(clamped.cy / safeH, 0, 1),
  };
}

/**
 * Arranges items largest-to-smallest in neat shelves inside the bounded canvas.
 * Assigns smaller items higher initial z-index so they never get buried on tight viewports.
 */
export function buildInitialLayout(
  items: VizItem[],
  sizes: Map<string, RectSize>,
  canvasWidth: number,
  canvasHeight: number,
): CanvasNodeLayout[] {
  if (items.length === 0) return [];

  const startPad = CANVAS_PADDING + 8;
  let pass = 0;
  let cursorX = startPad;
  let cursorY = startPad;
  let shelfHeight = 0;

  const nodes: CanvasNodeLayout[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const size = sizes.get(item.itemId) ?? {
      width: DEFAULT_MIN_CARD_WIDTH,
      height: DEFAULT_MIN_CARD_HEIGHT,
    };

    if (cursorX > startPad && cursorX + size.width > canvasWidth - CANVAS_PADDING) {
      cursorX = startPad + pass * 24;
      cursorY += shelfHeight + LAYOUT_GAP;
      shelfHeight = 0;
    }

    if (cursorY + size.height > canvasHeight - CANVAS_PADDING) {
      pass += 1;
      cursorX = startPad + ((pass * 28) % Math.max(80, Math.floor(canvasWidth / 3)));
      cursorY = startPad + ((pass * 28) % Math.max(80, Math.floor(canvasHeight / 3)));
      shelfHeight = 0;
    }

    const cx = cursorX + size.width / 2;
    const cy = cursorY + size.height / 2;
    const norm = pixelCenterToNormalized(cx, cy, size, canvasWidth, canvasHeight);

    nodes.push({
      itemId: item.itemId,
      x: norm.x,
      y: norm.y,
      zIndex: i + 1,
    });

    cursorX += size.width + LAYOUT_GAP;
    if (size.height > shelfHeight) {
      shelfHeight = size.height;
    }
  }

  return nodes;
}

function overlapAreaWithMargin(a: RectBox, b: RectBox, margin: number): number {
  const ox = Math.min(a.left + a.width + margin, b.left + b.width) - Math.max(a.left - margin, b.left);
  if (ox <= 0) return 0;
  const oy = Math.min(a.top + a.height + margin, b.top + b.height) - Math.max(a.top - margin, b.top);
  if (oy <= 0) return 0;
  return ox * oy;
}

function findOpenPosition(
  size: RectSize,
  placedBoxes: RectBox[],
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const minCx = CANVAS_PADDING + size.width / 2;
  const maxCx = canvasWidth - CANVAS_PADDING - size.width / 2;
  const minCy = CANVAS_PADDING + size.height / 2;
  const maxCy = canvasHeight - CANVAS_PADDING - size.height / 2;

  if (minCx >= maxCx || minCy >= maxCy) {
    return pixelCenterToNormalized(
      canvasWidth / 2,
      canvasHeight / 2,
      size,
      canvasWidth,
      canvasHeight,
    );
  }

  const step = 24;
  const margin = 10;
  let bestCx = minCx;
  let bestCy = minCy;
  let bestOverlap = Number.POSITIVE_INFINITY;

  for (let cy = minCy; cy <= maxCy; cy += step) {
    for (let cx = minCx; cx <= maxCx; cx += step) {
      const candidate: RectBox = {
        left: cx - size.width / 2,
        top: cy - size.height / 2,
        width: size.width,
        height: size.height,
        cx,
        cy,
      };
      let totalOverlap = 0;
      for (const box of placedBoxes) {
        totalOverlap += overlapAreaWithMargin(candidate, box, margin);
        if (totalOverlap >= bestOverlap) break;
      }

      if (totalOverlap === 0) {
        return pixelCenterToNormalized(cx, cy, size, canvasWidth, canvasHeight);
      }
      if (totalOverlap < bestOverlap) {
        bestOverlap = totalOverlap;
        bestCx = cx;
        bestCy = cy;
      }
    }
  }

  return pixelCenterToNormalized(bestCx, bestCy, size, canvasWidth, canvasHeight);
}

/**
 * Ensures every currently visible item has a CanvasNodeLayout entry.
 * - If the tab has no saved nodes yet, lays out all items largest-to-smallest.
 * - Otherwise preserves all existing node positions (including temporarily broken items)
 *   and auto-places only newly appearing items into open spots.
 */
export function reconcileTabNodes(
  existingNodes: CanvasNodeLayout[],
  items: VizItem[],
  sizes: Map<string, RectSize>,
  canvasWidth: number,
  canvasHeight: number,
): { nodes: CanvasNodeLayout[]; changed: boolean } {
  if (items.length === 0) {
    return { nodes: existingNodes, changed: false };
  }

  if (existingNodes.length === 0) {
    return {
      nodes: buildInitialLayout(items, sizes, canvasWidth, canvasHeight),
      changed: true,
    };
  }

  const byId = new Map<string, CanvasNodeLayout>();
  let maxZ = 0;
  for (const node of existingNodes) {
    byId.set(node.itemId, node);
    if (node.zIndex > maxZ) maxZ = node.zIndex;
  }

  const missingItems = items.filter((item) => !byId.has(item.itemId));
  if (missingItems.length === 0) {
    return { nodes: existingNodes, changed: false };
  }

  const placedBoxes: RectBox[] = [];
  for (const item of items) {
    const existing = byId.get(item.itemId);
    const size = sizes.get(item.itemId);
    if (existing !== undefined && size !== undefined) {
      placedBoxes.push(
        normalizedToRectBox(existing.x, existing.y, size, canvasWidth, canvasHeight),
      );
    }
  }

  const nextNodes = existingNodes.slice();
  for (const item of missingItems) {
    const size = sizes.get(item.itemId) ?? {
      width: DEFAULT_MIN_CARD_WIDTH,
      height: DEFAULT_MIN_CARD_HEIGHT,
    };
    const pos = findOpenPosition(size, placedBoxes, canvasWidth, canvasHeight);
    maxZ += 1;
    nextNodes.push({
      itemId: item.itemId,
      x: pos.x,
      y: pos.y,
      zIndex: maxZ,
    });
    placedBoxes.push(normalizedToRectBox(pos.x, pos.y, size, canvasWidth, canvasHeight));
  }

  return { nodes: nextNodes, changed: true };
}

export function bringNodeToFront(
  nodes: CanvasNodeLayout[],
  targetItemId: string,
): CanvasNodeLayout[] {
  const target = nodes.find((n) => n.itemId === targetItemId);
  if (target === undefined) return nodes;

  const others = nodes
    .filter((n) => n.itemId !== targetItemId)
    .sort((a, b) => a.zIndex - b.zIndex);

  const compacted: CanvasNodeLayout[] = others.map((node, index) => ({
    ...node,
    zIndex: index + 1,
  }));
  compacted.push({
    ...target,
    zIndex: others.length + 1,
  });

  return compacted;
}

export function formatCardPercent(value: number): string {
  const abs = Math.abs(value);
  if (abs > 0 && abs < 1) {
    return `${value.toFixed(2)}%`;
  }
  return `${value.toFixed(1)}%`;
}
