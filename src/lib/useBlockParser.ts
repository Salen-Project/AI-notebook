'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Editor, TLShape, TLDrawShape, TLGeoShape, TLLineShape, TLTextShape } from 'tldraw';
import { LatexShape } from './shapes/LatexShapeUtil';

// ============================================
// CONSTANTS
// ============================================
const CELL = 56; // grid cell size in canvas units (matches GRID_SIZE in Whiteboard)
// Margins for merging shapes into blocks - shapes within these margins will be grouped
const H_MERGE_MARGIN = CELL * 2;   // horizontal margin for merging shapes into a block (112px)
const V_MERGE_MARGIN = CELL * 1.5; // vertical margin for merging shapes into a block (84px)

// Minimum block area threshold - blocks smaller than this are ignored (avoids wasting OCR)
// 2 cell square units = 2 * (56 * 56) = 6272 square pixels
const MIN_BLOCK_AREA = 2 * CELL * CELL;

// Thresholds for block matching
const IOU_THRESHOLD = 0.5;           // IoU threshold for matching blocks
const SHARED_SHAPES_THRESHOLD = 0.5; // Shared shapes ratio threshold
const BBOX_TOLERANCE = 5;            // Tolerance for considering bbox as "same"

// ============================================
// TYPES
// ============================================
export type BBox = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type BlockState = 'changed' | 'old';

// Raw block from the grouping algorithm (before state/version)
export type RawBlock = {
  pageId: string;
  shapeIds: string[];
  bbox: BBox;
};

// Block content type - what kind of content was recognized
export type BlockContentType = 'math' | 'visual' | 'unknown';

// Full block with state and versioning
export type Block = {
  id: string;
  pageId: string;
  shapeIds: string[];
  bbox: BBox;
  state: BlockState;
  version: number;
  lastOcrVersion?: number;
  ocrText?: string;           // LaTeX for math content
  ocrConfidence?: number;
  contentType?: BlockContentType;  // Type of content (math, visual, unknown)
  visualDescription?: string;      // Description for visual content (graphs/charts)
};

// ============================================
// HELPER FUNCTIONS
// ============================================

// Simple ID generator
let blockIdCounter = 0;
function generateBlockId(): string {
  return `block-${Date.now()}-${blockIdCounter++}`;
}

// Get bounding box for any supported shape type
export function getShapeBBox(shape: TLShape): BBox | null {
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

      return { x1: minX, y1: minY, x2: maxX, y2: maxY };
    }

    case 'geo': {
      const geoShape = shape as TLGeoShape;
      return {
        x1: geoShape.x,
        y1: geoShape.y,
        x2: geoShape.x + geoShape.props.w,
        y2: geoShape.y + geoShape.props.h,
      };
    }

    case 'line': {
      const lineShape = shape as TLLineShape;
      const points = Object.values(lineShape.props.points);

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

      return { x1: minX, y1: minY, x2: maxX, y2: maxY };
    }

    case 'text': {
      const textShape = shape as TLTextShape;
      return {
        x1: textShape.x,
        y1: textShape.y,
        x2: textShape.x + (textShape.props.w || 100),
        y2: textShape.y + 30,
      };
    }

    case 'latex': {
      const latexShape = shape as LatexShape;
      return {
        x1: latexShape.x,
        y1: latexShape.y,
        x2: latexShape.x + latexShape.props.w,
        y2: latexShape.y + latexShape.props.h,
      };
    }

    default: {
      const s = shape as TLShape & { props?: { w?: number; h?: number } };
      const w = s.props?.w || 50;
      const h = s.props?.h || 50;
      return {
        x1: shape.x,
        y1: shape.y,
        x2: shape.x + w,
        y2: shape.y + h,
      };
    }
  }
}

// Check if two rectangles overlap
export function rectanglesOverlap(a: BBox, b: BBox): boolean {
  return !(a.x2 < b.x1 || b.x2 < a.x1 || a.y2 < b.y1 || b.y2 < a.y1);
}

// Compute union of two bounding boxes
export function unionBBox(a: BBox, b: BBox): BBox {
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

// Get center of a bounding box
function getBBoxCenter(bbox: BBox): { x: number; y: number } {
  return {
    x: (bbox.x1 + bbox.x2) / 2,
    y: (bbox.y1 + bbox.y2) / 2,
  };
}

// Distance between two points
function distance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// Expand a bounding box by margins
function expandBBox(bbox: BBox): BBox {
  return {
    x1: bbox.x1 - H_MERGE_MARGIN,
    y1: bbox.y1 - V_MERGE_MARGIN,
    x2: bbox.x2 + H_MERGE_MARGIN,
    y2: bbox.y2 + V_MERGE_MARGIN,
  };
}

// ============================================
// IoU (Intersection over Union) for bounding boxes
// ============================================
export function bboxIoU(a: BBox, b: BBox): number {
  const interX1 = Math.max(a.x1, b.x1);
  const interY1 = Math.max(a.y1, b.y1);
  const interX2 = Math.min(a.x2, b.x2);
  const interY2 = Math.min(a.y2, b.y2);

  const interW = Math.max(0, interX2 - interX1);
  const interH = Math.max(0, interY2 - interY1);
  const interArea = interW * interH;

  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);

  if (areaA === 0 || areaB === 0) return 0;

  return interArea / (areaA + areaB - interArea);
}

// ============================================
// Check if raw block matches a previous block
// ============================================
function isSameLogicalBlock(raw: RawBlock, prev: Block): boolean {
  // Must be on the same page
  if (raw.pageId !== prev.pageId) return false;

  // Check IoU
  const iou = bboxIoU(raw.bbox, prev.bbox);
  if (iou > IOU_THRESHOLD) return true;

  // Check shared shapes ratio
  const sharedCount = raw.shapeIds.filter(id => prev.shapeIds.includes(id)).length;
  const minCount = Math.min(raw.shapeIds.length, prev.shapeIds.length);
  if (minCount > 0 && sharedCount / minCount > SHARED_SHAPES_THRESHOLD) return true;

  return false;
}

// ============================================
// Check if block has changed (for state assignment)
// ============================================
function hasBlockChanged(raw: RawBlock, prev: Block): boolean {
  // Check if bbox changed significantly
  const bboxDiff =
    Math.abs(raw.bbox.x1 - prev.bbox.x1) > BBOX_TOLERANCE ||
    Math.abs(raw.bbox.y1 - prev.bbox.y1) > BBOX_TOLERANCE ||
    Math.abs(raw.bbox.x2 - prev.bbox.x2) > BBOX_TOLERANCE ||
    Math.abs(raw.bbox.y2 - prev.bbox.y2) > BBOX_TOLERANCE;

  if (bboxDiff) return true;

  // Check if shapeIds changed
  if (raw.shapeIds.length !== prev.shapeIds.length) return true;

  const sortedRaw = [...raw.shapeIds].sort();
  const sortedPrev = [...prev.shapeIds].sort();

  for (let i = 0; i < sortedRaw.length; i++) {
    if (sortedRaw[i] !== sortedPrev[i]) return true;
  }

  return false;
}

// ============================================
// Find best matching previous block
// ============================================
function findBestMatch(raw: RawBlock, prevBlocks: Block[], matchedIds: Set<string>): Block | null {
  let bestMatch: Block | null = null;
  let bestScore = 0;

  for (const prev of prevBlocks) {
    // Skip already matched blocks
    if (matchedIds.has(prev.id)) continue;

    if (!isSameLogicalBlock(raw, prev)) continue;

    // Calculate match score (combine IoU and shared shapes)
    const iou = bboxIoU(raw.bbox, prev.bbox);
    const sharedCount = raw.shapeIds.filter(id => prev.shapeIds.includes(id)).length;
    const minCount = Math.min(raw.shapeIds.length, prev.shapeIds.length);
    const sharedRatio = minCount > 0 ? sharedCount / minCount : 0;

    const score = iou * 0.5 + sharedRatio * 0.5;

    if (score > bestScore) {
      bestScore = score;
      bestMatch = prev;
    }
  }

  return bestMatch;
}

// ============================================
// Add state and version to raw blocks
// ============================================
function addStateAndVersion(rawBlocks: RawBlock[], prevBlocks: Block[]): Block[] {
  const newBlocks: Block[] = [];
  const matchedPrevBlockIds = new Set<string>();

  for (const raw of rawBlocks) {
    const match = findBestMatch(raw, prevBlocks, matchedPrevBlockIds);

    if (match === null) {
      // New block - always starts as 'changed' (needs OCR)
      newBlocks.push({
        id: generateBlockId(),
        pageId: raw.pageId,
        shapeIds: raw.shapeIds,
        bbox: raw.bbox,
        state: 'changed',
        version: 1,
        lastOcrVersion: undefined,
      });
    } else {
      // Matched with existing block
      matchedPrevBlockIds.add(match.id);

      const changed = hasBlockChanged(raw, match);

      // If block changed, mark as 'changed' (needs OCR)
      // If block hasn't changed, keep its previous state
      // (if it was 'old' after OCR, it stays 'old')
      newBlocks.push({
        id: match.id,  // Keep the same ID
        pageId: raw.pageId,
        shapeIds: raw.shapeIds,
        bbox: raw.bbox,
        state: changed ? 'changed' : match.state,
        version: changed ? match.version + 1 : match.version,
        lastOcrVersion: match.lastOcrVersion,
        ocrText: changed ? undefined : match.ocrText, // Clear OCR if changed
        ocrConfidence: changed ? undefined : match.ocrConfidence,
        contentType: changed ? undefined : match.contentType, // Clear content type if changed
        visualDescription: changed ? undefined : match.visualDescription, // Clear visual description if changed
      });
    }
  }

  return newBlocks;
}

// ============================================
// BUILD RAW BLOCKS FROM SHAPES (existing grouping logic)
// ============================================
function buildRawBlocksFromShapes(editor: Editor): RawBlock[] {
  const pageId = editor.getCurrentPageId();
  const allShapes = editor.getCurrentPageShapes();

  // Filter to relevant shape types (including custom latex shapes)
  // Exclude specific AI annotation shapes (highlights, arrows, circles) from block parsing
  // but keep other AI shapes like labels, boxes, underlines
  const relevantTypes = ['draw', 'line', 'text', 'geo', 'latex'];
  
  // AI shape types that should be excluded from block parsing
  // (these are decorative annotations, not content)
  const excludedAiPrefixes = ['ai-highlight', 'ai-arrow', 'ai-circle', 'ai-underline', 'ai-box'];
  
  const shapes = allShapes.filter((s) => {
    // Must be a relevant shape type
    if (!relevantTypes.includes(s.type)) return false;
    
    // Check if this is an AI annotation shape that should be excluded
    const shapeId = s.id as string;
    for (const prefix of excludedAiPrefixes) {
      if (shapeId.includes(prefix)) return false;
    }
    
    return true;
  });

  const rawBlocks: RawBlock[] = [];

  for (const shape of shapes) {
    const shapeBox = getShapeBBox(shape);
    if (!shapeBox) continue;

    const shapeCenter = getBBoxCenter(shapeBox);

    // Find candidate blocks whose expanded bbox overlaps this shape
    let bestBlock: RawBlock | null = null;
    let bestDistance = Infinity;

    for (const block of rawBlocks) {
      const expanded = expandBBox(block.bbox);

      if (rectanglesOverlap(expanded, shapeBox)) {
        const blockCenter = getBBoxCenter(block.bbox);
        const dist = distance(shapeCenter, blockCenter);

        if (dist < bestDistance) {
          bestDistance = dist;
          bestBlock = block;
        }
      }
    }

    if (bestBlock) {
      // Add shape to existing block
      bestBlock.shapeIds.push(shape.id);
      bestBlock.bbox = unionBBox(bestBlock.bbox, shapeBox);
    } else {
      // Create new raw block
      rawBlocks.push({
        pageId,
        shapeIds: [shape.id],
        bbox: shapeBox,
      });
    }
  }

  // Filter out blocks that are too small (area < MIN_BLOCK_AREA)
  // This avoids wasting OCR on tiny marks or dots
  const filteredBlocks = rawBlocks.filter((block) => {
    const width = block.bbox.x2 - block.bbox.x1;
    const height = block.bbox.y2 - block.bbox.y1;
    const area = width * height;
    return area >= MIN_BLOCK_AREA;
  });

  return filteredBlocks;
}

// ============================================
// HOOK
// ============================================
export type BlockParserResult = {
  blocks: Block[];
  setBlocks: React.Dispatch<React.SetStateAction<Block[]>>;
  blocksRef: React.MutableRefObject<Block[]>;
};

export function useBlockParser(editor: Editor | null): BlockParserResult {
  const [blocks, setBlocks] = useState<Block[]>([]);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const prevBlocksRef = useRef<Block[]>([]);

  const updateBlocks = useCallback(() => {
    if (!editor) return;

    const prevBlocks = prevBlocksRef.current;
    const rawBlocks = buildRawBlocksFromShapes(editor);
    const newBlocks = addStateAndVersion(rawBlocks, prevBlocks);

    // Debug: log state changes
    const changedCount = newBlocks.filter(b => b.state === 'changed').length;
    const oldCount = newBlocks.filter(b => b.state === 'old').length;
    if (newBlocks.length > 0) {
      console.log(`[BlockParser] Blocks: ${newBlocks.length} (changed: ${changedCount}, old: ${oldCount})`);
    }

    prevBlocksRef.current = newBlocks;
    setBlocks(newBlocks);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;

    // Initial update
    updateBlocks();

    // Set up interval for updates every 100ms
    intervalRef.current = setInterval(updateBlocks, 100);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [editor, updateBlocks]);

  return { blocks, setBlocks, blocksRef: prevBlocksRef };
}
