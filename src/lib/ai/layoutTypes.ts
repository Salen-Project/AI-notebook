/**
 * TypeScript types for AI layout operations
 * These types define the structure of operations returned by the AI layout engine
 */

// Anchor points for positioning
export type Anchor = 'top' | 'bottom' | 'left' | 'right' | 'center';

// Label positions relative to target element
export type LabelPosition =
  | 'above'
  | 'below'
  | 'left'
  | 'right'
  | 'above_right'
  | 'below_right'
  | 'above_left'
  | 'below_left';

// Region drawing modes
export type RegionMode = 'highlight' | 'outline';

// Region relations
export type RegionRelation = 'under' | 'over' | 'between' | 'around';

// ============================================
// OPERATION TYPES
// ============================================

/**
 * Draw a circle/ellipse around an element
 */
export interface CircleElementOp {
  op: 'circle_element';
  target: string;
  padding?: number;
}

/**
 * Draw a rectangle/box around an element
 */
export interface BoxElementOp {
  op: 'box_element';
  target: string;
  padding?: number;
}

/**
 * Draw an underline below an element
 */
export interface UnderlineElementOp {
  op: 'underline_element';
  target: string;
  offset?: number;
  thickness?: number;
}

/**
 * Highlight an element (semi-transparent background)
 */
export interface HighlightElementOp {
  op: 'highlight_element';
  target: string;
  padding?: number;
}

/**
 * Draw an arrow between two elements
 */
export interface ArrowBetweenOp {
  op: 'arrow_between';
  from: string;
  to: string;
  from_anchor?: Anchor;
  to_anchor?: Anchor;
}

/**
 * Place a text label near an element
 */
export interface LabelNearOp {
  op: 'label_near';
  target: string;
  text: string;
  position: LabelPosition;
  offset?: { dx: number; dy: number };
}

/**
 * Draw a region covering multiple elements
 */
export interface DrawRegionOp {
  op: 'draw_region';
  mode: RegionMode;
  targets: string[];
  relation: RegionRelation;
  margin?: number;
}

// ============================================
// UNION TYPE FOR ALL OPERATIONS
// ============================================

export type LayoutOperation =
  | CircleElementOp
  | BoxElementOp
  | UnderlineElementOp
  | HighlightElementOp
  | ArrowBetweenOp
  | LabelNearOp
  | DrawRegionOp;

// ============================================
// API RESPONSE TYPE
// ============================================

export interface LayoutResponse {
  operations: LayoutOperation[];
}

// ============================================
// API REQUEST TYPE
// ============================================

export interface LayoutRequest {
  instruction: string;
  elements: Array<{
    id: string;
    type: string;
    text: string | null;
    bounds: { x: number; y: number; w: number; h: number };
    meta: {
      role: string;
      side: string;
    };
  }>;
}

// ============================================
// TYPE GUARDS
// ============================================

export function isCircleElementOp(op: LayoutOperation): op is CircleElementOp {
  return op.op === 'circle_element';
}

export function isBoxElementOp(op: LayoutOperation): op is BoxElementOp {
  return op.op === 'box_element';
}

export function isUnderlineElementOp(op: LayoutOperation): op is UnderlineElementOp {
  return op.op === 'underline_element';
}

export function isHighlightElementOp(op: LayoutOperation): op is HighlightElementOp {
  return op.op === 'highlight_element';
}

export function isArrowBetweenOp(op: LayoutOperation): op is ArrowBetweenOp {
  return op.op === 'arrow_between';
}

export function isLabelNearOp(op: LayoutOperation): op is LabelNearOp {
  return op.op === 'label_near';
}

export function isDrawRegionOp(op: LayoutOperation): op is DrawRegionOp {
  return op.op === 'draw_region';
}
