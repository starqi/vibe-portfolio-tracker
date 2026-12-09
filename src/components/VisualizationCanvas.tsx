import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  CanvasNodeLayout,
  PortfolioSnapshot,
  VisualizationTab,
} from '../types';
import {
  bringNodeToFront,
  buildInitialLayout,
  computeRectSizes,
  extractVizItems,
  formatCardPercent,
  normalizedToRectBox,
  pixelCenterToNormalized,
  reconcileTabNodes,
  type RectSize,
} from '../viz/layout';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface VisualizationCanvasProps {
  tab: VisualizationTab;
  snapshot: PortfolioSnapshot;
  saveStatus: SaveStatus;
  saveLabel: string;
  saveTooltip: string;
  onUpdateNodes: (
    tabId: string,
    nextNodes: CanvasNodeLayout[],
    immediate: boolean,
  ) => void;
}

interface ActiveDrag {
  itemId: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startCx: number;
  startCy: number;
  size: RectSize;
  didMove: boolean;
  zOrderChanged: boolean;
  latestNodes: CanvasNodeLayout[];
}

function clampFont(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function VisualizationCanvas({
  tab,
  snapshot,
  saveStatus,
  saveLabel,
  saveTooltip,
  onUpdateNodes,
}: VisualizationCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [dragNodes, setDragNodes] = useState<CanvasNodeLayout[] | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (el === null) return;

    function measure(): void {
      const node = canvasRef.current;
      if (node === null) return;
      const rect = node.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      setCanvasSize((prev) =>
        prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH },
      );
    }

    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Cancel any in-flight drag state if switching tabs.
  useEffect(() => {
    dragRef.current = null;
    setDragNodes(null);
    setDraggingItemId(null);
  }, [tab.id]);

  const { items, hiddenBrokenCount } = useMemo(
    () => extractVizItems(snapshot),
    [snapshot],
  );

  const hasMeasuredCanvas = canvasSize.width > 0 && canvasSize.height > 0;

  const sizes = useMemo(() => {
    if (!hasMeasuredCanvas) return new Map<string, RectSize>();
    return computeRectSizes(items, canvasSize.width, canvasSize.height);
  }, [items, canvasSize.width, canvasSize.height, hasMeasuredCanvas]);

  const reconciled = useMemo(() => {
    if (!hasMeasuredCanvas) {
      return { nodes: tab.nodes, changed: false };
    }
    return reconcileTabNodes(
      tab.nodes,
      items,
      sizes,
      canvasSize.width,
      canvasSize.height,
    );
  }, [
    tab.nodes,
    items,
    sizes,
    canvasSize.width,
    canvasSize.height,
    hasMeasuredCanvas,
  ]);

  useEffect(() => {
    if (reconciled.changed && dragRef.current === null) {
      onUpdateNodes(tab.id, reconciled.nodes, true);
    }
  }, [reconciled, tab.id, onUpdateNodes]);

  const effectiveNodes = dragNodes ?? reconciled.nodes;

  const nodeById = useMemo(() => {
    const map = new Map<string, CanvasNodeLayout>();
    for (const node of effectiveNodes) {
      map.set(node.itemId, node);
    }
    return map;
  }, [effectiveNodes]);

  function handleResetLayout(): void {
    if (!hasMeasuredCanvas || items.length === 0) return;
    const resetNodes = buildInitialLayout(
      items,
      sizes,
      canvasSize.width,
      canvasSize.height,
    );
    dragRef.current = null;
    setDragNodes(null);
    setDraggingItemId(null);
    onUpdateNodes(tab.id, resetNodes, true);
  }

  function handleCardPointerDown(
    e: React.PointerEvent<HTMLDivElement>,
    itemId: string,
  ): void {
    if (e.button !== 0 || !hasMeasuredCanvas) return;
    const size = sizes.get(itemId);
    const currentNode = nodeById.get(itemId);
    if (size === undefined || currentNode === undefined) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const maxZ = effectiveNodes.reduce(
      (acc, n) => (n.zIndex > acc ? n.zIndex : acc),
      0,
    );
    const zOrderChanged = currentNode.zIndex < maxZ;
    const raisedNodes = zOrderChanged
      ? bringNodeToFront(effectiveNodes, itemId)
      : effectiveNodes.slice();

    const startBox = normalizedToRectBox(
      currentNode.x,
      currentNode.y,
      size,
      canvasSize.width,
      canvasSize.height,
    );

    dragRef.current = {
      itemId,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCx: startBox.cx,
      startCy: startBox.cy,
      size,
      didMove: false,
      zOrderChanged,
      latestNodes: raisedNodes,
    };

    setDraggingItemId(itemId);
    setDragNodes(raisedNodes);
  }

  function handleCardPointerMove(
    e: React.PointerEvent<HTMLDivElement>,
    itemId: string,
  ): void {
    const drag = dragRef.current;
    if (
      drag === null ||
      drag.itemId !== itemId ||
      drag.pointerId !== e.pointerId ||
      !hasMeasuredCanvas
    ) {
      return;
    }

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      drag.didMove = true;
    }

    const nextNorm = pixelCenterToNormalized(
      drag.startCx + dx,
      drag.startCy + dy,
      drag.size,
      canvasSize.width,
      canvasSize.height,
    );

    const nextNodes = drag.latestNodes.map((node) =>
      node.itemId === itemId ? { ...node, x: nextNorm.x, y: nextNorm.y } : node,
    );
    drag.latestNodes = nextNodes;
    setDragNodes(nextNodes);
  }

  function finishDrag(
    e: React.PointerEvent<HTMLDivElement>,
    itemId: string,
  ): void {
    const drag = dragRef.current;
    if (
      drag === null ||
      drag.itemId !== itemId ||
      drag.pointerId !== e.pointerId
    ) {
      return;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const finalNodes = drag.latestNodes;
    const shouldCommit = drag.didMove || drag.zOrderChanged;

    dragRef.current = null;
    setDraggingItemId(null);
    setDragNodes(null);

    if (shouldCommit) {
      onUpdateNodes(tab.id, finalNodes, true);
    }
  }

  return (
    <section className="viz-view">
      <div className="viz-toolbar">
        <div className="viz-toolbar-meta">
          <span className="viz-count">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
          {hiddenBrokenCount > 0 && (
            <span
              className="viz-broken-note"
              title="Rows with missing prices or zero value are excluded from the canvas"
            >
              · {hiddenBrokenCount} broken hidden
            </span>
          )}
        </div>

        <div className="viz-toolbar-actions">
          <button
            type="button"
            className="viz-reset-btn"
            disabled={items.length === 0}
            onClick={handleResetLayout}
          >
            Reset Layout
          </button>

          <span
            className={`save-pill save-pill-compact save-pill-${saveStatus}`}
            title={saveTooltip}
          >
            <span className="save-dot" />
            {saveLabel}
          </span>
        </div>
      </div>

      <div ref={canvasRef} className="viz-canvas" data-testid="viz-canvas">
        {items.length === 0 ? (
          <div className="viz-empty">
            No non-broken holdings, cash, or options to visualize yet. Add rows or
            refresh prices in the <strong>Holdings</strong> tab.
          </div>
        ) : (
          hasMeasuredCanvas &&
          items.map((item) => {
            const node = nodeById.get(item.itemId);
            const size = sizes.get(item.itemId);
            if (node === undefined || size === undefined) return null;

            const box = normalizedToRectBox(
              node.x,
              node.y,
              size,
              canvasSize.width,
              canvasSize.height,
            );

            const isDragging = draggingItemId === item.itemId;
            const showShortTag = item.isShort && box.height >= 56;
            const labelSize = clampFont(
              Math.round(Math.min(box.width * 0.145, box.height * 0.24)),
              11,
              22,
            );
            const pctSize = clampFont(Math.round(labelSize * 0.8), 10, 15);
            const pctText = formatCardPercent(item.percentage);
            const cardTitle = item.isShort
              ? item.shortSharesText !== undefined
                ? `${item.label} (Short · ${item.shortSharesText}) — ${pctText}`
                : `${item.label} (Short) — ${pctText}`
              : `${item.label} — ${pctText}`;

            return (
              <div
                key={item.itemId}
                data-testid={`viz-card-${item.itemId}`}
                data-item-id={item.itemId}
                data-kind={item.kind}
                data-short={item.isShort ? 'true' : undefined}
                className={`viz-card viz-card-${item.kind}${
                  item.isShort ? ' viz-card-short' : ''
                }${isDragging ? ' viz-card-dragging' : ''}`}
                title={cardTitle}
                style={{
                  left: `${box.left}px`,
                  top: `${box.top}px`,
                  width: `${box.width}px`,
                  height: `${box.height}px`,
                  zIndex: node.zIndex,
                }}
                onPointerDown={(e) => handleCardPointerDown(e, item.itemId)}
                onPointerMove={(e) => handleCardPointerMove(e, item.itemId)}
                onPointerUp={(e) => finishDrag(e, item.itemId)}
                onPointerCancel={(e) => finishDrag(e, item.itemId)}
              >
                {showShortTag && <span className="viz-card-short-tag">SHORT</span>}
                <span
                  className="viz-card-label"
                  style={{ fontSize: `${labelSize}px` }}
                >
                  {item.label}
                </span>
                <span
                  className="viz-card-pct"
                  style={{ fontSize: `${pctSize}px` }}
                >
                  {pctText}
                </span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
