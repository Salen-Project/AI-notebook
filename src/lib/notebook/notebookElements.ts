import { Editor, TLShape, TLDrawShape, TLGeoShape, TLTextShape, TLLineShape } from 'tldraw';

// ============================================
// NOTEBOOK ELEMENT TYPES
// ============================================

export type NotebookElementType =
  | 'text'
  | 'equation'
  | 'graph'
  | 'title'
  | 'axis'
  | 'diagram'
  | 'other';

export type NotebookElementRole =
  | 'question'
  | 'answer'
  | 'step'
  | 'note'
  | 'none';

export interface NotebookElement {
  id: string; // tldraw shape id
  displayId?: string; // User-visible ID (e.g., "B1", "B2") for referencing in commands
  type: NotebookElementType;
  text: string | null;
  bounds: { x: number; y: number; w: number; h: number };
  meta: {
    role: NotebookElementRole;
    side: 'left' | 'right' | 'center' | 'unknown';
  };
}

// ============================================
// CONSTANTS
// ============================================

// Page dimensions (from Whiteboard.tsx)
const GRID_SIZE = 56;
const HORIZONTAL_CELLS = 30;
const PAGE_WIDTH = GRID_SIZE * HORIZONTAL_CELLS; // 1680
const NOTEBOOK_LEFT = -PAGE_WIDTH / 2;
const NOTEBOOK_RIGHT = PAGE_WIDTH / 2;

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Determine if text looks like an equation/math expression
 */
function looksLikeEquation(text: string): boolean {
  if (!text) return false;
  // Check for common math patterns: =, +, -, *, /, ^, sqrt, fractions
  const mathPatterns = [
    /[=+\-*/^]/, // operators
    /\d+\s*[+\-*/]\s*\d+/, // arithmetic operations
    /[xyz]\s*=/, // variable assignments
    /\d+[xyz]/, // coefficients with variables
    /\^2|\^3|sqrt|frac/, // powers, roots, fractions
    /\(.*\)/, // parentheses
  ];
  return mathPatterns.some((pattern) => pattern.test(text));
}

/**
 * Determine if text looks like a title
 */
function looksLikeTitle(text: string): boolean {
  if (!text) return false;
  // Titles are usually short, capitalized, or contain keywords
  const trimmed = text.trim();
  if (trimmed.length > 50) return false;
  if (/^(example|problem|question|exercise|section|chapter)\s*\d*/i.test(trimmed)) return true;
  if (/^[A-Z][A-Z\s]+$/.test(trimmed)) return true; // ALL CAPS
  return false;
}

/**
 * Determine the role based on text content
 */
function inferRole(text: string | null): NotebookElementRole {
  if (!text) return 'none';
  const lower = text.toLowerCase();

  // Questions often start with these patterns
  if (/^(solve|find|calculate|determine|what|how|why|evaluate)/i.test(text)) {
    return 'question';
  }

  // Answers often contain "=" followed by a simple value
  if (/^[xyz]\s*=\s*[\d.]+$/i.test(text.trim())) {
    return 'answer';
  }

  // Steps often contain step indicators
  if (/^(step\s*\d|therefore|thus|hence|so,)/i.test(text)) {
    return 'step';
  }

  // Notes often contain note indicators
  if (/^(note|remember|hint|tip)/i.test(text)) {
    return 'note';
  }

  return 'none';
}

/**
 * Determine the side (left/right/center) based on x position
 */
function inferSide(x: number, width: number): 'left' | 'right' | 'center' | 'unknown' {
  const centerX = x + width / 2;
  const pageCenter = 0; // Page is centered at x=0
  const threshold = PAGE_WIDTH / 6; // ~280px

  if (centerX < pageCenter - threshold) return 'left';
  if (centerX > pageCenter + threshold) return 'right';
  return 'center';
}

/**
 * Get bounding box for a shape
 */
function getShapeBounds(shape: TLShape): { x: number; y: number; w: number; h: number } | null {
  switch (shape.type) {
    case 'draw': {
      const drawShape = shape as TLDrawShape;
      const points: { x: number; y: number }[] = [];

      for (const segment of drawShape.props.segments) {
        for (const point of segment.points) {
          points.push({
            x: drawShape.x + point.x,
            y: drawShape.y + point.y,
          });
        }
      }

      if (points.length === 0) return null;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }

      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }

    case 'geo': {
      const geoShape = shape as TLGeoShape;
      return {
        x: geoShape.x,
        y: geoShape.y,
        w: geoShape.props.w,
        h: geoShape.props.h,
      };
    }

    case 'text': {
      const textShape = shape as TLTextShape;
      return {
        x: textShape.x,
        y: textShape.y,
        w: textShape.props.w || 100,
        h: 30, // Approximate height for text
      };
    }

    case 'line': {
      const lineShape = shape as TLLineShape;
      const points = Object.values(lineShape.props.points) as Array<{ id: string; index: string; x: number; y: number }>;

      if (points.length === 0) return null;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of points) {
        const px = lineShape.x + p.x;
        const py = lineShape.y + p.y;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }

      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }

    default: {
      const s = shape as TLShape & { props?: { w?: number; h?: number } };
      const w = s.props?.w || 50;
      const h = s.props?.h || 50;
      return {
        x: shape.x,
        y: shape.y,
        w,
        h,
      };
    }
  }
}

/**
 * Extract plain text from tldraw richText structure
 */
function extractTextFromRichText(richText: unknown): string | null {
  if (!richText || typeof richText !== 'object') return null;
  const rt = richText as { content?: Array<{ content?: Array<{ text?: string }> }> };
  if (!rt.content) return null;

  // Extract text from nested content structure
  const texts: string[] = [];
  for (const block of rt.content) {
    if (block.content) {
      for (const node of block.content) {
        if (node.text) {
          texts.push(node.text);
        }
      }
    }
  }
  return texts.length > 0 ? texts.join(' ') : null;
}

/**
 * Get text content from a shape (if it has any)
 */
function getShapeText(shape: TLShape): string | null {
  switch (shape.type) {
    case 'text': {
      const textShape = shape as TLTextShape;
      // tldraw uses richText structure now
      const props = textShape.props as { richText?: unknown; text?: string };
      if (props.richText) {
        return extractTextFromRichText(props.richText);
      }
      return props.text || null;
    }
    case 'geo': {
      const geoShape = shape as TLGeoShape;
      // Geo shapes may also have richText
      const props = geoShape.props as { richText?: unknown; text?: string };
      if (props.richText) {
        return extractTextFromRichText(props.richText);
      }
      return props.text || null;
    }
    default:
      return null;
  }
}

/**
 * Infer the element type from shape properties
 */
function inferElementType(shape: TLShape, text: string | null): NotebookElementType {
  // Check if shape has meta indicating type
  const meta = shape.meta as { elementType?: string; source?: string } | undefined;
  if (meta?.elementType) {
    return meta.elementType as NotebookElementType;
  }

  // For text shapes
  if (shape.type === 'text') {
    if (looksLikeTitle(text || '')) return 'title';
    if (looksLikeEquation(text || '')) return 'equation';
    return 'text';
  }

  // For geo shapes
  if (shape.type === 'geo') {
    const geoShape = shape as TLGeoShape;
    // If it has text, treat it like a text/equation
    if (text) {
      if (looksLikeEquation(text)) return 'equation';
      return 'text';
    }
    // Otherwise it's a diagram element
    return 'diagram';
  }

  // For draw shapes, assume it's a drawing/diagram
  if (shape.type === 'draw') {
    return 'other';
  }

  // For line shapes, could be axis or diagram
  if (shape.type === 'line') {
    return 'axis';
  }

  return 'other';
}

// ============================================
// MAIN EXTRACTION FUNCTION
// ============================================

/**
 * Extract semantic notebook elements from the current tldraw page
 */
export function getNotebookElementsFromEditor(editor: Editor): NotebookElement[] {
  const allShapes = editor.getCurrentPageShapes();
  const elements: NotebookElement[] = [];

  // Filter to relevant shape types
  const relevantTypes = ['draw', 'geo', 'text', 'line'];
  const shapes = allShapes.filter((s: TLShape) => {
    // Exclude AI-generated shapes
    const meta = s.meta as { source?: string } | undefined;
    if (meta?.source === 'ai') return false;
    return relevantTypes.includes(s.type);
  });

  for (const shape of shapes) {
    const bounds = getShapeBounds(shape);
    if (!bounds) continue;

    // Skip very small shapes (likely dots or artifacts)
    if (bounds.w < 5 && bounds.h < 5) continue;

    const text = getShapeText(shape);
    const type = inferElementType(shape, text);
    const role = inferRole(text);
    const side = inferSide(bounds.x, bounds.w);

    elements.push({
      id: shape.id,
      type,
      text,
      bounds,
      meta: {
        role,
        side,
      },
    });
  }

  return elements;
}

/**
 * Get element by ID from elements array
 */
export function getElementById(elements: NotebookElement[], id: string): NotebookElement | undefined {
  return elements.find((e) => e.id === id);
}
