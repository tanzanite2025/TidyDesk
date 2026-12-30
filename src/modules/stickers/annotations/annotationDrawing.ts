import { rectFromPoints, snapAnglePoint, snapSquarePoint, type SnipPoint } from '../snipGeometry';
import type { AnnotationOp, AnnotationStyle, AnnotationTool } from './types';

export type DrawingTool = Exclude<AnnotationTool, 'select' | 'text' | 'step'>;

/** Build the preview and the final shape from the same pointer samples. */
export function buildDrawingAnnotation(
  tool: DrawingTool,
  id: string,
  style: AnnotationStyle,
  start: SnipPoint,
  point: SnipPoint,
  shiftKey: boolean,
  previous?: AnnotationOp
): AnnotationOp {
  switch (tool) {
    case 'rect':
    case 'ellipse': {
      const box = rectFromPoints(start, shiftKey ? snapSquarePoint(start, point) : point);
      return tool === 'rect'
        ? { id, type: tool, ...box, cornerRadius: 2, style }
        : { id, type: tool, ...box, style };
    }
    case 'arrow':
    case 'line':
      return { id, type: tool, start, end: shiftKey ? snapAnglePoint(start, point) : point, style };
    case 'brush':
    case 'highlighter':
    case 'mosaic': {
      const points = previous && 'points' in previous ? previous.points : [start];
      const last = points[points.length - 1];
      const moved = Math.hypot(point.x - last.x, point.y - last.y) >= 2;
      return { id, type: tool, points: moved ? [...points, point] : points, style };
    }
  }
}

export function isDrawingLargeEnoughToCommit(op: AnnotationOp): boolean {
  switch (op.type) {
    case 'rect':
    case 'ellipse':
      return op.width >= 3 || op.height >= 3;
    case 'arrow':
    case 'line':
      return Math.hypot(op.end.x - op.start.x, op.end.y - op.start.y) >= 4;
    default:
      return true;
  }
}
