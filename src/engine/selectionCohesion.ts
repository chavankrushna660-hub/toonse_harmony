import { ArtSubLayerId, DrawingCell, Point2D, StudioLayer, VectorStroke } from './types';
import { distanceToSegment, getStrokesBounds, pointInPolygon } from './math';

export const ART_SUB_ORDER_FRONT_TO_BACK: ArtSubLayerId[] = ['overlay', 'line', 'colour', 'underlay'];
export const ART_SUB_ORDER_BACK_TO_FRONT: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];

/**
 * Returns all strokes from a DrawingCell ordered front-to-back for fast top-most hit-testing.
 */
export function getAllCellStrokesFrontToBack(cell: DrawingCell | undefined): VectorStroke[] {
  if (!cell) return [];
  return [
    ...cell.art.overlay,
    ...cell.art.line,
    ...cell.art.colour,
    ...cell.art.underlay,
  ];
}

/**
 * Returns all strokes from a DrawingCell ordered back-to-front for rendering.
 */
export function getAllCellStrokesBackToFront(cell: DrawingCell | undefined): VectorStroke[] {
  if (!cell) return [];
  return [
    ...cell.art.underlay,
    ...cell.art.colour,
    ...cell.art.line,
    ...cell.art.overlay,
  ];
}

/**
 * Expands a set of selected stroke IDs to ALWAYS include every stroke sharing
 * the same `groupId` (e.g. an outline stroke and its painted fill).
 * This guarantees strokes and fills can NEVER detach during select, move,
 * scale, rotate, skew, deform, duplicate, delete, or 3D extraction.
 */
export function expandSelectionWithGroups(
  allStrokes: VectorStroke[],
  seedIds: string[],
  isUnifiedObject = false
): string[] {
  if (isUnifiedObject) {
    return allStrokes.map((s) => s.id);
  }
  if (seedIds.length === 0) return [];
  const selectedSet = new Set(seedIds);
  const groupSet = new Set<string>();
  for (const s of allStrokes) {
    if (selectedSet.has(s.id) && s.groupId) {
      groupSet.add(s.groupId);
    }
  }
  if (groupSet.size === 0) {
    return seedIds;
  }
  const expanded: string[] = [];
  const seen = new Set<string>();
  for (const s of allStrokes) {
    if ((selectedSet.has(s.id) || (s.groupId && groupSet.has(s.groupId))) && !seen.has(s.id)) {
      seen.add(s.id);
      expanded.push(s.id);
    }
  }
  return expanded;
}

/**
 * Ultra-fast front-to-back hit-test with bounding-box pre-rejection.
 * Handles outlines, thick brush strokes, fills (point-in-polygon), text, and single dots.
 */
export function fastHitTestStrokes(
  strokesBackToFront: VectorStroke[],
  point: Point2D,
  tolerance = 10
): VectorStroke | null {
  const px = point.x;
  const py = point.y;

  for (let i = strokesBackToFront.length - 1; i >= 0; i--) {
    const s = strokesBackToFront[i];
    const pts = s.points;
    const len = pts.length;
    if (len === 0) continue;

    // Fast inline bbox pre-rejection (avoids allocating objects per stroke!)
    let minX = pts[0].x;
    let maxX = pts[0].x;
    let minY = pts[0].y;
    let maxY = pts[0].y;
    for (let k = 1; k < len; k++) {
      const x = pts[k].x;
      const y = pts[k].y;
      if (x < minX) minX = x;
      else if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      else if (y > maxY) maxY = y;
    }

    const threshold = Math.max(tolerance, (s.size || 2) * 0.65);
    if (
      px < minX - threshold ||
      px > maxX + threshold ||
      py < minY - threshold ||
      py > maxY + threshold
    ) {
      continue;
    }

    if (s.kind === 'fill' && len >= 3) {
      if (pointInPolygon(point, pts)) return s;
      continue;
    }

    if (s.kind === 'text') {
      const b = getStrokesBounds([s]);
      if (
        b &&
        px >= b.minX - threshold &&
        px <= b.maxX + threshold &&
        py >= b.minY - threshold &&
        py <= b.maxY + threshold
      ) {
        return s;
      }
      continue;
    }

    if (len === 1) {
      if (Math.hypot(px - pts[0].x, py - pts[0].y) <= threshold) return s;
      continue;
    }

    for (let j = 0; j < len - 1; j++) {
      if (distanceToSegment(point, pts[j], pts[j + 1]) <= threshold) {
        return s;
      }
    }
  }
  return null;
}

/**
 * Finds the IDs of all strokes enclosed by a newly created Paint Bucket fill
 * so we can assign a single shared `groupId` linking outline(s) and fill(s) forever.
 */
export function linkFillWithNearbyOutlines(
  cell: DrawingCell,
  newFill: VectorStroke,
  preferredGroupId?: string
): { groupId: string; linkedStrokeIds: string[] } {
  const fillBounds = getStrokesBounds([newFill]);
  const allStrokes = getAllCellStrokesBackToFront(cell);

  // Reuse an existing groupId if any touching outline already has one
  let chosenGroupId = preferredGroupId || newFill.groupId || '';
  const linkedIds: string[] = [];

  if (fillBounds) {
    const pad = 28;
    for (const s of allStrokes) {
      if (s.kind === 'fill' || s.kind === 'text' || s.kind === 'gapCloser') continue;
      if (s.points.length === 0) continue;
      const sb = getStrokesBounds([s]);
      if (!sb) continue;
      const overlaps =
        sb.maxX >= fillBounds.minX - pad &&
        sb.minX <= fillBounds.maxX + pad &&
        sb.maxY >= fillBounds.minY - pad &&
        sb.minY <= fillBounds.maxY + pad;
      if (!overlaps) continue;

      // Check if at least one point of the stroke lies inside or right on the fill boundary
      const touches =
        s.points.some((pt) => {
          if (pointInPolygon(pt, newFill.points)) return true;
          for (let i = 0; i < newFill.points.length; i += Math.max(1, Math.floor(newFill.points.length / 24))) {
            if (Math.hypot(pt.x - newFill.points[i].x, pt.y - newFill.points[i].y) <= pad) {
              return true;
            }
          }
          return false;
        }) ||
        Math.hypot(sb.cx - fillBounds.cx, sb.cy - fillBounds.cy) <=
          Math.max(fillBounds.width, fillBounds.height) * 0.65;

      if (touches) {
        linkedIds.push(s.id);
        if (!chosenGroupId && s.groupId) {
          chosenGroupId = s.groupId;
        }
      }
    }
  }

  if (!chosenGroupId) {
    chosenGroupId = `grp_pair_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  }

  return { groupId: chosenGroupId, linkedStrokeIds: linkedIds };
}

/**
 * Stamps a stroke's exact resolved hex color into `customColor` so switching
 * or editing palette pots later NEVER unexpectedly alters existing artwork.
 */
export function lockStrokeExactColor(stroke: VectorStroke, resolvedHex: string | undefined): VectorStroke {
  if (!resolvedHex) return stroke;
  return { ...stroke, customColor: stroke.customColor || resolvedHex };
}

/**
 * Ensures every fill & outline inside a layer drawing cell shares a unified
 * groupId and locked exact color when needed.
 */
export function applyGroupToDrawingStrokes(
  cell: DrawingCell,
  strokeIdsToLink: string[],
  groupId: string,
  extraFillSubLayer?: { sub: ArtSubLayerId; fill: VectorStroke }
): DrawingCell {
  const linkSet = new Set(strokeIdsToLink);
  const mapList = (sub: ArtSubLayerId, list: VectorStroke[]) => {
    const mapped = list.map((s) => (linkSet.has(s.id) ? { ...s, groupId } : s));
    if (extraFillSubLayer && extraFillSubLayer.sub === sub) {
      mapped.push({ ...extraFillSubLayer.fill, groupId });
    }
    return mapped;
  };
  return {
    ...cell,
    art: {
      overlay: mapList('overlay', cell.art.overlay),
      line: mapList('line', cell.art.line),
      colour: mapList('colour', cell.art.colour),
      underlay: mapList('underlay', cell.art.underlay),
    },
  };
}

/**
 * Clamps 3D Z-axis scale cleanly to [0, 30] where 0 is a flat 2D card
 * and 1..30 is extruded 3D relief depth thickness.
 */
export function clampScaleZ(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(30, value));
}

/**
 * Checks whether a 2D projected quad contains a screen point (fast winding test).
 * Used for instant 1-click selection in 3D Space regardless of rotation/perspective.
 */
export function pointInProjectedQuad(
  pt: Point2D,
  quad: Point2D[],
  paddingPx = 10
): boolean {
  if (quad.length < 3) return false;
  if (pointInPolygon(pt, quad)) return true;
  if (paddingPx > 0) {
    for (let i = 0; i < quad.length; i++) {
      const a = quad[i];
      const b = quad[(i + 1) % quad.length];
      if (distanceToSegment(pt, a, b) <= paddingPx) return true;
    }
  }
  return false;
}

/**
 * Resolves exact color hex for a stroke without drifting if palette pots change.
 */
export function getStableStrokeHex(
  stroke: VectorStroke,
  paletteMap: Map<string, { color: string }>
): string {
  if (stroke.customColor) return stroke.customColor;
  return paletteMap.get(stroke.colorId)?.color || '#18181B';
}

/**
 * Helper to check if a layer has any stroke matching a quick hit test in 2D.
 */
export function layerMatchesQuickPick(
  layer: StudioLayer,
  cell: DrawingCell | undefined,
  localPt: Point2D,
  tolerance: number
): VectorStroke | null {
  if (!layer.visible || layer.locked || layer.in3DSpace || !cell) return null;
  const all = getAllCellStrokesBackToFront(cell);
  return fastHitTestStrokes(all, localPt, tolerance);
}
