import { Editor, createShapeId, TLShapeId, TLShape } from 'tldraw';
import {
  LayoutOperation,
  Anchor,
  LabelPosition,
  isCircleElementOp,
  isBoxElementOp,
  isUnderlineElementOp,
  isHighlightElementOp,
  isArrowBetweenOp,
  isLabelNearOp,
  isDrawRegionOp,
} from '../ai/layoutTypes';
import { NotebookElement } from './notebookElements';

// ============================================
// CONSTANTS
// ============================================

// Default colors for AI-generated shapes
const AI_COLORS = {
  circle: 'blue' as const,
  box: 'blue' as const,
  underline: 'red' as const,
  highlight: 'yellow' as const,
  arrow: 'blue' as const,
  label: 'black' as const,
  region: 'light-blue' as const,
};

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Generate a unique shape ID for AI-created shapes
 */
function generateAiShapeId(prefix: string): TLShapeId {
  return createShapeId(`ai-${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`);
}

/**
 * Calculate anchor point on an element's bounds
 */
function anchorPoint(
  bounds: { x: number; y: number; w: number; h: number },
  anchor: Anchor
): { x: number; y: number } {
  const { x, y, w, h } = bounds;
  switch (anchor) {
    case 'top':
      return { x: x + w / 2, y };
    case 'bottom':
      return { x: x + w / 2, y: y + h };
    case 'left':
      return { x, y: y + h / 2 };
    case 'right':
      return { x: x + w, y: y + h / 2 };
    case 'center':
    default:
      return { x: x + w / 2, y: y + h / 2 };
  }
}

/**
 * Estimate text dimensions based on text length and font size
 * Font size is 28px, average character width ~14px
 */
function estimateTextDimensions(text: string): { w: number; h: number } {
  const avgCharWidth = 14;
  const lineHeight = 40; // ~28px font + padding

  // Rough estimation for math content
  const effectiveLength = text.replace(/\\[a-z]+/g, 'X').length; // LaTeX commands count as ~1 char
  const estimatedWidth = Math.max(80, Math.min(400, effectiveLength * avgCharWidth));

  return { w: estimatedWidth, h: lineHeight };
}

/**
 * Calculate label position relative to target element
 * Ensures labels don't overlap with the target block
 */
function labelPosition(
  bounds: { x: number; y: number; w: number; h: number },
  position: LabelPosition,
  offset?: { dx: number; dy: number },
  textSize?: { w: number; h: number }
): { x: number; y: number } {
  const dx = offset?.dx ?? 0;
  const dy = offset?.dy ?? 0;
  const margin = 20; // Increased margin to prevent overlap
  const textW = textSize?.w ?? 150;
  const textH = textSize?.h ?? 40;

  switch (position) {
    case 'above':
      // Left-aligned with block, positioned above with margin for text height
      return { x: bounds.x + dx, y: bounds.y - margin - textH + dy };
    case 'below':
      // Left-aligned with block, positioned below
      return { x: bounds.x + dx, y: bounds.y + bounds.h + margin + dy };
    case 'left':
      // Positioned to the left, text right edge should not cross block left edge
      return { x: bounds.x - margin - textW + dx, y: bounds.y + dy };
    case 'right':
      // Positioned to the right of block
      return { x: bounds.x + bounds.w + margin + dx, y: bounds.y + dy };
    case 'above_right':
      return { x: bounds.x + bounds.w + margin + dx, y: bounds.y - margin - textH + dy };
    case 'below_right':
      return { x: bounds.x + bounds.w + margin + dx, y: bounds.y + bounds.h + margin + dy };
    case 'above_left':
      return { x: bounds.x - margin - textW + dx, y: bounds.y - margin - textH + dy };
    case 'below_left':
      return { x: bounds.x - margin - textW + dx, y: bounds.y + bounds.h + margin + dy };
    default:
      return { x: bounds.x + dx, y: bounds.y + dy };
  }
}

/**
 * Calculate union bounding box for multiple elements
 */
function unionBounds(
  elements: NotebookElement[]
): { x: number; y: number; w: number; h: number } | null {
  if (elements.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    minX = Math.min(minX, el.bounds.x);
    minY = Math.min(minY, el.bounds.y);
    maxX = Math.max(maxX, el.bounds.x + el.bounds.w);
    maxY = Math.max(maxY, el.bounds.y + el.bounds.h);
  }

  return {
    x: minX,
    y: minY,
    w: maxX - minX,
    h: maxY - minY,
  };
}

// ============================================
// OPERATION HANDLERS
// ============================================

/**
 * Create a circle/ellipse around an element
 */
function createCircleShape(
  editor: Editor,
  element: NotebookElement,
  padding: number
): TLShapeId {
  const id = generateAiShapeId('circle');
  const { x, y, w, h } = element.bounds;

  // Create ellipse that encompasses the element with padding
  const ellipseW = w + padding * 2;
  const ellipseH = h + padding * 2;

  editor.createShape({
    id,
    type: 'geo',
    x: x - padding,
    y: y - padding,
    props: {
      geo: 'ellipse',
      w: ellipseW,
      h: ellipseH,
      fill: 'none',
      color: AI_COLORS.circle,
      size: 'm',
    },
    meta: {
      source: 'ai',
    },
  });

  return id;
}

/**
 * Create a box/rectangle around an element
 */
function createBoxShape(
  editor: Editor,
  element: NotebookElement,
  padding: number
): TLShapeId {
  const id = generateAiShapeId('box');
  const { x, y, w, h } = element.bounds;

  editor.createShape({
    id,
    type: 'geo',
    x: x - padding,
    y: y - padding,
    props: {
      geo: 'rectangle',
      w: w + padding * 2,
      h: h + padding * 2,
      fill: 'none',
      color: AI_COLORS.box,
      size: 'm',
    },
    meta: {
      source: 'ai',
    },
  });

  return id;
}

/**
 * Create an underline below an element
 */
function createUnderlineShape(
  editor: Editor,
  element: NotebookElement,
  offset: number,
  thickness: number
): TLShapeId {
  const id = generateAiShapeId('underline');
  const { x, y, w, h } = element.bounds;

  // Create a line below the element
  const lineY = y + h + offset;

  editor.createShape({
    id,
    type: 'line',
    x: x,
    y: lineY,
    props: {
      points: {
        a1: { id: 'a1', index: 'a1', x: 0, y: 0 },
        a2: { id: 'a2', index: 'a2', x: w, y: 0 },
      },
      color: AI_COLORS.underline,
      size: thickness > 2 ? 'l' : 'm',
    },
    meta: {
      source: 'ai',
    },
  });

  return id;
}

/**
 * Create a highlight behind an element
 * Uses a bright yellow rectangle
 */
function createHighlightShape(
  editor: Editor,
  element: NotebookElement,
  padding: number
): TLShapeId {
  const id = generateAiShapeId('highlight');
  const { x, y, w, h } = element.bounds;

  // Create a bright yellow highlight rectangle
  // Using 'solid' fill with 'orange' color for more visibility
  // (tldraw's 'yellow' is quite pale, orange gives a better highlighter effect)
  editor.createShape({
    id,
    type: 'geo',
    x: x - padding,
    y: y - padding,
    opacity: 0.5, // 50% opacity - visible but see-through
    props: {
      geo: 'rectangle',
      w: w + padding * 2,
      h: h + padding * 2,
      fill: 'solid', // Solid colored fill
      color: 'orange', // Orange is more visible than yellow in tldraw
      size: 's',
      dash: 'solid',
    },
    meta: {
      source: 'ai',
    },
  });

  // Move the highlight behind other shapes
  editor.sendToBack([id]);

  return id;
}

/**
 * Create an arrow between two elements
 */
function createArrowShape(
  editor: Editor,
  fromElement: NotebookElement,
  toElement: NotebookElement,
  fromAnchor: Anchor,
  toAnchor: Anchor
): TLShapeId {
  const id = generateAiShapeId('arrow');

  const startPoint = anchorPoint(fromElement.bounds, fromAnchor);
  const endPoint = anchorPoint(toElement.bounds, toAnchor);

  editor.createShape({
    id,
    type: 'arrow',
    x: startPoint.x,
    y: startPoint.y,
    props: {
      start: { x: 0, y: 0 },
      end: { x: endPoint.x - startPoint.x, y: endPoint.y - startPoint.y },
      color: AI_COLORS.arrow,
      size: 'm',
      arrowheadEnd: 'arrow',
    },
    meta: {
      source: 'ai',
    },
  });

  return id;
}

/**
 * Create a LaTeX shape (custom tldraw shape that renders KaTeX)
 * The shape integrates natively with tldraw - can be erased, selected, moved
 */
function createLatexShape(
  editor: Editor,
  element: NotebookElement,
  text: string,
  position: LabelPosition,
  offset?: { dx: number; dy: number }
): TLShapeId {
  const id = generateAiShapeId('latex');

  // Estimate text dimensions for proper positioning
  const textDims = estimateTextDimensions(text);
  const pos = labelPosition(element.bounds, position, offset, textDims);

  // Use estimated dimensions for the shape
  const estimatedWidth = textDims.w;
  const estimatedHeight = textDims.h;

  editor.createShape({
    id,
    type: 'latex',
    x: pos.x,
    y: pos.y,
    props: {
      w: estimatedWidth,
      h: estimatedHeight,
      text: text,
      scale: 1,
    },
    meta: {
      source: 'ai',
    },
  });

  return id;
}

/**
 * Create a region covering multiple elements
 */
function createRegionShape(
  editor: Editor,
  elements: NotebookElement[],
  mode: 'highlight' | 'outline',
  margin: number
): TLShapeId | null {
  const bounds = unionBounds(elements);
  if (!bounds) return null;

  const id = generateAiShapeId('region');

  editor.createShape({
    id,
    type: 'geo',
    x: bounds.x - margin,
    y: bounds.y - margin,
    props: {
      geo: 'rectangle',
      w: bounds.w + margin * 2,
      h: bounds.h + margin * 2,
      fill: mode === 'highlight' ? 'semi' : 'none',
      color: AI_COLORS.region,
      size: 'm',
    },
    meta: {
      source: 'ai',
    },
  });

  // If highlight mode, send to back
  if (mode === 'highlight') {
    editor.sendToBack([id]);
  }

  return id;
}

// ============================================
// MAIN FUNCTION
// ============================================

/**
 * Apply AI layout operations to the tldraw editor
 * Returns array of created shape IDs for potential undo
 * Labels are now created as native 'latex' shapes that integrate with tldraw
 */
export function applyLayoutOperations(
  editor: Editor,
  elements: NotebookElement[],
  operations: LayoutOperation[]
): TLShapeId[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const createdShapeIds: TLShapeId[] = [];

  editor.run(() => {
    for (const op of operations) {
      try {
        if (isCircleElementOp(op)) {
          const element = byId.get(op.target);
          if (element) {
            const id = createCircleShape(editor, element, op.padding ?? 16);
            createdShapeIds.push(id);
          }
        } else if (isBoxElementOp(op)) {
          const element = byId.get(op.target);
          if (element) {
            const id = createBoxShape(editor, element, op.padding ?? 8);
            createdShapeIds.push(id);
          }
        } else if (isUnderlineElementOp(op)) {
          const element = byId.get(op.target);
          if (element) {
            const id = createUnderlineShape(
              editor,
              element,
              op.offset ?? 4,
              op.thickness ?? 2
            );
            createdShapeIds.push(id);
          }
        } else if (isHighlightElementOp(op)) {
          const element = byId.get(op.target);
          if (element) {
            const id = createHighlightShape(editor, element, op.padding ?? 4);
            createdShapeIds.push(id);
          }
        } else if (isArrowBetweenOp(op)) {
          const fromElement = byId.get(op.from);
          const toElement = byId.get(op.to);
          if (fromElement && toElement) {
            const id = createArrowShape(
              editor,
              fromElement,
              toElement,
              op.from_anchor ?? 'center',
              op.to_anchor ?? 'center'
            );
            createdShapeIds.push(id);
          }
        } else if (isLabelNearOp(op)) {
          // Labels are now created as native 'latex' shapes with KaTeX rendering
          const element = byId.get(op.target);
          if (element) {
            const id = createLatexShape(
              editor,
              element,
              op.text,
              op.position,
              op.offset
            );
            createdShapeIds.push(id);
          }
        } else if (isDrawRegionOp(op)) {
          const targetElements = op.targets
            .map((id) => byId.get(id))
            .filter((e): e is NotebookElement => e !== undefined);
          if (targetElements.length > 0) {
            const id = createRegionShape(
              editor,
              targetElements,
              op.mode,
              op.margin ?? 12
            );
            if (id) {
              createdShapeIds.push(id);
            }
          }
        }
      } catch (error) {
        console.error('[AI Operations] Error applying operation:', op, error);
      }
    }
  });

  console.log(`[AI Operations] Applied ${operations.length} operations, created ${createdShapeIds.length} shapes`);
  return createdShapeIds;
}

/**
 * Remove all AI-generated shapes from the canvas
 */
export function removeAllAiShapes(editor: Editor): void {
  const allShapes = editor.getCurrentPageShapes();
  const aiShapeIds = allShapes
    .filter((shape: TLShape) => {
      const meta = shape.meta as { source?: string } | undefined;
      return meta?.source === 'ai';
    })
    .map((shape: TLShape) => shape.id);

  if (aiShapeIds.length > 0) {
    editor.deleteShapes(aiShapeIds);
    console.log(`[AI Operations] Removed ${aiShapeIds.length} AI-generated shapes`);
  }
}

/**
 * Remove specific AI-generated shapes by their IDs
 */
export function removeAiShapes(editor: Editor, shapeIds: TLShapeId[]): void {
  if (shapeIds.length > 0) {
    editor.deleteShapes(shapeIds);
    console.log(`[AI Operations] Removed ${shapeIds.length} AI-generated shapes`);
  }
}
