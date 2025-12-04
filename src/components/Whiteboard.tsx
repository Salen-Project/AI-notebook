'use client';

import {
  Tldraw,
  Editor,
  TLShape,
  TLDrawShape,
  TLGeoShape,
  TLComponents,
  useEditor,
  track,
  TLShapePartial,
  STROKE_SIZES,
  FONT_SIZES,
  DefaultSizeStyle,
  DefaultColorStyle,
  useValue,
  DefaultToolbar,
  TldrawUiButton,
  TldrawUiButtonIcon,
  SelectToolbarItem,
  HandToolbarItem,
  DrawToolbarItem,
  EraserToolbarItem,
  TextToolbarItem,
  RectangleToolbarItem,
  EllipseToolbarItem,
  TriangleToolbarItem,
  DiamondToolbarItem,
  GeoShapeGeoStyle,
} from 'tldraw';
import 'tldraw/tldraw.css';
import { useCallback, useState, useEffect, memo, useRef } from 'react';
import { useBlockParser, Block } from '@/lib/useBlockParser';
import {
  exportCurrentPageAsCanvas,
  runMathpixOcrForBlock,
} from '@/lib/mathpix';
import { LatexLabel } from './LatexLabel';
import { AiPromptBar } from './AiPromptBar';
import { LatexShapeUtil } from '@/lib/shapes/LatexShapeUtil';

// ============================================
// PAGE CONFIGURATION
// ============================================
const GRID_SIZE = 56; // Grid cell size in world units
const HORIZONTAL_CELLS = 30; // Number of cells horizontally
const PAGE_WIDTH = GRID_SIZE * HORIZONTAL_CELLS; // 56 * 30 = 1680
const PAGE_HEIGHT = Math.round(PAGE_WIDTH * 1.414); // A4 aspect ratio (√2 ≈ 1.414) = ~2375
const PAGE_GAP = 60; // Gap between pages

// Notebook bounds (horizontally centered at x=0)
const NOTEBOOK_LEFT = -PAGE_WIDTH / 2;
const NOTEBOOK_RIGHT = PAGE_WIDTH / 2;

// Number of pages to render
const TOTAL_PAGES = 100;

// Top boundary (where page 1 starts) - allow some gray area above
const FIRST_PAGE_TOP = 0;
const TOP_MARGIN = PAGE_HEIGHT / 2; // Allow half page height of gray area above first page

// Colors
const GRAY_OVERLAY_COLOR = '#F5F5F5'; // Gray for non-writable areas (sides, top, gaps)
const NOTEBOOK_PAPER_COLOR = '#F8F7E9'; // Cream/off-white for notebook paper

// Calculate Y position for a given page number (0-indexed)
const getPageTop = (pageIndex: number) => pageIndex * (PAGE_HEIGHT + PAGE_GAP);
const getPageBottom = (pageIndex: number) => getPageTop(pageIndex) + PAGE_HEIGHT;

// Check if a Y coordinate is within a page (not in gap)
function isInPageArea(y: number): boolean {
  if (y < FIRST_PAGE_TOP) return false;

  const pageIndex = Math.floor(y / (PAGE_HEIGHT + PAGE_GAP));
  const positionInCycle = y - pageIndex * (PAGE_HEIGHT + PAGE_GAP);

  return positionInCycle <= PAGE_HEIGHT;
}

// Clamp Y coordinate to nearest valid page area
function clampYToPage(y: number): number {
  if (y < FIRST_PAGE_TOP) return FIRST_PAGE_TOP;

  const pageIndex = Math.floor(y / (PAGE_HEIGHT + PAGE_GAP));
  const positionInCycle = y - pageIndex * (PAGE_HEIGHT + PAGE_GAP);

  if (positionInCycle <= PAGE_HEIGHT) {
    return y; // Already in page area
  }

  // In gap area - move to nearest page boundary
  const pageBottom = pageIndex * (PAGE_HEIGHT + PAGE_GAP) + PAGE_HEIGHT;
  const nextPageTop = (pageIndex + 1) * (PAGE_HEIGHT + PAGE_GAP);

  const distToBottom = y - pageBottom;
  const distToNextTop = nextPageTop - y;

  return distToBottom < distToNextTop ? pageBottom - 1 : nextPageTop;
}

// ============================================
// NOTEBOOK BACKGROUND COMPONENT
// ============================================
const NotebookBackground = track(() => {
  const editor = useEditor();
  const zoom = editor.getCamera().z;
  const viewportBounds = editor.getViewportScreenBounds();

  // Use tldraw's built-in coordinate conversion
  const leftEdge = editor.pageToScreen({ x: NOTEBOOK_LEFT, y: 0 });
  const rightEdge = editor.pageToScreen({ x: NOTEBOOK_RIGHT, y: 0 });
  const worldOrigin = editor.pageToScreen({ x: 0, y: 0 });

  const notebookLeftScreen = leftEdge.x;
  const notebookRightScreen = rightEdge.x;

  // Grid pattern size in screen pixels
  const gridPatternSize = GRID_SIZE * zoom;

  // Calculate which pages are visible
  const viewportTop = editor.screenToPage({ x: 0, y: 0 });
  const viewportBottom = editor.screenToPage({ x: 0, y: viewportBounds.height });

  const firstVisiblePage = Math.max(0, Math.floor(viewportTop.y / (PAGE_HEIGHT + PAGE_GAP)));
  const lastVisiblePage = Math.min(
    TOTAL_PAGES - 1,
    Math.ceil(viewportBottom.y / (PAGE_HEIGHT + PAGE_GAP))
  );

  // Calculate grid X offset for alignment with world coordinates
  const worldOriginLocalX = worldOrigin.x - notebookLeftScreen;
  const gridOffsetX = ((worldOriginLocalX % gridPatternSize) + gridPatternSize) % gridPatternSize;

  // Clamp values for visibility
  const visibleLeft = Math.max(0, notebookLeftScreen);
  const visibleRight = Math.min(viewportBounds.width, notebookRightScreen);
  const visibleWidth = Math.max(0, visibleRight - visibleLeft);
  const clipAdjustX = notebookLeftScreen < 0 ? -notebookLeftScreen : 0;
  const adjustedGridOffsetX = ((gridOffsetX - clipAdjustX) % gridPatternSize + gridPatternSize) % gridPatternSize;

  // Generate visible pages
  const visiblePages: { index: number; topScreen: number; heightScreen: number }[] = [];
  for (let i = firstVisiblePage; i <= lastVisiblePage; i++) {
    const pageTopWorld = getPageTop(i);
    const pageBottomWorld = getPageBottom(i);

    const pageTopScreen = editor.pageToScreen({ x: 0, y: pageTopWorld });
    const pageBottomScreen = editor.pageToScreen({ x: 0, y: pageBottomWorld });

    const pageHeightScreen = pageBottomScreen.y - pageTopScreen.y;

    visiblePages.push({
      index: i,
      topScreen: pageTopScreen.y,
      heightScreen: pageHeightScreen,
    });
  }

  // Calculate the top of first page in screen coordinates
  const firstPageTopScreen = editor.pageToScreen({ x: 0, y: FIRST_PAGE_TOP }).y;

  return (
    <>
      {/* Top gray overlay - above first page */}
      {firstPageTopScreen > 0 && (
        <div
          className="absolute left-0 right-0 pointer-events-none"
          style={{
            top: 0,
            height: firstPageTopScreen,
            backgroundColor: GRAY_OVERLAY_COLOR,
          }}
        />
      )}

      {/* Left gray overlay - non-writable area */}
      {notebookLeftScreen > 0 && (
        <div
          className="absolute top-0 bottom-0 pointer-events-none"
          style={{
            left: 0,
            width: notebookLeftScreen,
            backgroundColor: GRAY_OVERLAY_COLOR,
          }}
        />
      )}

      {/* Right gray overlay - non-writable area */}
      {notebookRightScreen < viewportBounds.width && (
        <div
          className="absolute top-0 bottom-0 pointer-events-none"
          style={{
            left: notebookRightScreen,
            right: 0,
            backgroundColor: GRAY_OVERLAY_COLOR,
          }}
        />
      )}

      {/* Render each visible A4 page */}
      {visiblePages.map((page) => (
        <div key={page.index}>
          {/* Page paper with quad-ruled grid */}
          {visibleWidth > 0 && (
            <div
              className="absolute pointer-events-none"
              style={{
                left: visibleLeft,
                top: page.topScreen,
                width: visibleWidth,
                height: page.heightScreen,
                backgroundColor: NOTEBOOK_PAPER_COLOR,
                backgroundImage: `
                  linear-gradient(to right, #d0d0d8 1px, transparent 1px),
                  linear-gradient(to bottom, #d0d0d8 1px, transparent 1px)
                `,
                backgroundSize: `${gridPatternSize}px ${gridPatternSize}px`,
                backgroundPosition: `${adjustedGridOffsetX}px 0px`,
                boxShadow: `
                  0 2px 8px rgba(0,0,0,0.12),
                  0 4px 16px rgba(0,0,0,0.08)
                `,
                borderRadius: '2px',
              }}
            />
          )}

          {/* Page number */}
          <div
            className="absolute pointer-events-none flex items-center justify-center"
            style={{
              left: notebookRightScreen - 60 * zoom,
              top: page.topScreen + page.heightScreen - 40 * zoom,
              width: 50 * zoom,
              height: 30 * zoom,
              fontSize: `${14 * zoom}px`,
              color: '#999',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            {page.index + 1}
          </div>

          {/* Left edge shadow */}
          {notebookLeftScreen > -10 && notebookLeftScreen < viewportBounds.width && (
            <div
              className="absolute pointer-events-none"
              style={{
                left: notebookLeftScreen - 1,
                top: page.topScreen,
                width: 3,
                height: page.heightScreen,
                background: 'linear-gradient(to right, rgba(0,0,0,0.1), transparent)',
              }}
            />
          )}

          {/* Right edge shadow */}
          {notebookRightScreen > 0 && notebookRightScreen < viewportBounds.width + 10 && (
            <div
              className="absolute pointer-events-none"
              style={{
                left: notebookRightScreen - 2,
                top: page.topScreen,
                width: 3,
                height: page.heightScreen,
                background: 'linear-gradient(to left, rgba(0,0,0,0.1), transparent)',
              }}
            />
          )}
        </div>
      ))}

      {/* Gap areas between pages (non-writable) */}
      {visiblePages.slice(0, -1).map((page, idx) => {
        const gapTopScreen = page.topScreen + page.heightScreen;
        const nextPage = visiblePages[idx + 1];
        if (!nextPage) return null;
        const gapHeightScreen = nextPage.topScreen - gapTopScreen;

        if (gapHeightScreen <= 0) return null;

        return (
          <div
            key={`gap-${page.index}`}
            className="absolute pointer-events-none"
            style={{
              left: visibleLeft,
              top: gapTopScreen,
              width: visibleWidth,
              height: gapHeightScreen,
              backgroundColor: GRAY_OVERLAY_COLOR,
            }}
          />
        );
      })}
    </>
  );
});

// ============================================
// SHAPE CONSTRAINT FUNCTIONS
// ============================================

function clampToNotebook(x: number): number {
  return Math.max(NOTEBOOK_LEFT, Math.min(NOTEBOOK_RIGHT, x));
}

// Get the page index for a Y coordinate (-1 if in gap or above first page)
function getPageIndexForY(y: number): number {
  if (y < FIRST_PAGE_TOP) return -1;

  const pageIndex = Math.floor(y / (PAGE_HEIGHT + PAGE_GAP));
  const positionInCycle = y - pageIndex * (PAGE_HEIGHT + PAGE_GAP);

  if (positionInCycle <= PAGE_HEIGHT) {
    return pageIndex;
  }

  return -1; // In gap
}

function constrainDrawShape(shape: TLDrawShape): TLDrawShape {
  let modified = false;
  const shapeX = shape.x;
  const shapeY = shape.y;

  const constrainedSegments = shape.props.segments.map((segment) => {
    if (segment.points.length === 0) {
      return segment;
    }

    // Find the first valid point to determine which page this stroke started on
    let startingPageIndex = -1;
    for (const point of segment.points) {
      const absoluteY = shapeY + point.y;
      const absoluteX = shapeX + point.x;

      // Check if point is within notebook bounds horizontally
      if (absoluteX >= NOTEBOOK_LEFT && absoluteX <= NOTEBOOK_RIGHT) {
        const pageIdx = getPageIndexForY(absoluteY);
        if (pageIdx >= 0) {
          startingPageIndex = pageIdx;
          break;
        }
      }
    }

    // If no valid starting page found, keep all points but clamp X
    if (startingPageIndex === -1) {
      const constrainedPoints = segment.points.map((point) => {
        const absoluteX = shapeX + point.x;
        let newX = point.x;

        if (absoluteX < NOTEBOOK_LEFT) {
          newX = NOTEBOOK_LEFT - shapeX;
        } else if (absoluteX > NOTEBOOK_RIGHT) {
          newX = NOTEBOOK_RIGHT - shapeX;
        }

        if (newX !== point.x) {
          modified = true;
          return { ...point, x: newX };
        }
        return point;
      });
      return { ...segment, points: constrainedPoints };
    }

    // Filter points to only include those on the starting page and within notebook X bounds
    const startingPageTop = getPageTop(startingPageIndex);
    const startingPageBottom = getPageBottom(startingPageIndex);

    const filteredPoints = segment.points.filter((point) => {
      const absoluteX = shapeX + point.x;
      const absoluteY = shapeY + point.y;

      // Must be within notebook horizontal bounds
      if (absoluteX < NOTEBOOK_LEFT || absoluteX > NOTEBOOK_RIGHT) {
        return false;
      }

      // Must be within the starting page's vertical bounds
      if (absoluteY < startingPageTop || absoluteY > startingPageBottom) {
        return false;
      }

      return true;
    });

    if (filteredPoints.length !== segment.points.length) {
      modified = true;
    }

    // If we filtered out all points, return empty segment
    if (filteredPoints.length === 0) {
      return { ...segment, points: [] };
    }

    return { ...segment, points: filteredPoints };
  });

  // Filter out empty segments
  const nonEmptySegments = constrainedSegments.filter(
    (segment) => segment.points.length > 0
  );

  if (modified) {
    return {
      ...shape,
      props: {
        ...shape.props,
        segments: nonEmptySegments.length > 0 ? nonEmptySegments : [{ type: 'free' as const, points: [] }],
      },
    };
  }

  return shape;
}

function constrainGeoShape(shape: TLGeoShape): TLGeoShape {
  const shapeX = shape.x;
  const shapeY = shape.y;
  const shapeWidth = shape.props.w;

  let newX = shapeX;
  let newY = shapeY;
  let newWidth = shapeWidth;

  // Constrain X
  if (shapeX < NOTEBOOK_LEFT) {
    newX = NOTEBOOK_LEFT;
  }
  if (newX + newWidth > NOTEBOOK_RIGHT) {
    newWidth = Math.max(20, NOTEBOOK_RIGHT - newX);
  }

  // Constrain Y to page areas
  if (!isInPageArea(shapeY)) {
    newY = clampYToPage(shapeY);
  }

  if (newX !== shapeX || newY !== shapeY || newWidth !== shapeWidth) {
    return {
      ...shape,
      x: newX,
      y: newY,
      props: {
        ...shape.props,
        w: newWidth,
      },
    };
  }

  return shape;
}

function constrainGenericShape<T extends TLShape>(shape: T): T {
  const newX = clampToNotebook(shape.x);
  const newY = isInPageArea(shape.y) ? shape.y : clampYToPage(shape.y);

  if (newX !== shape.x || newY !== shape.y) {
    return { ...shape, x: newX, y: newY };
  }

  return shape;
}

// ============================================
// BLOCK OVERLAY COMPONENT
// ============================================
// Border colors based on block state
const STATE_COLORS = {
  changed: '#eab308',  // yellow - needs OCR
  old: '#9ca3af',      // light grey - OCR applied
};

function BlockOverlayRenderer({ editor, blocks }: { editor: Editor; blocks: Block[] }) {
  const [, forceUpdate] = useState(0);

  // Force re-render when camera changes
  useEffect(() => {
    const unsubscribe = editor.store.listen(() => {
      forceUpdate((n) => n + 1);
    }, { scope: 'document' });

    return () => unsubscribe();
  }, [editor]);

  if (blocks.length === 0) return null;

  // Padding to add around blocks (in page coordinates)
  const BLOCK_PADDING = 8;

  return (
    <>
      {blocks.map((block) => {
        // Convert page coordinates to screen coordinates with padding
        const topLeft = editor.pageToScreen({
          x: block.bbox.x1 - BLOCK_PADDING,
          y: block.bbox.y1 - BLOCK_PADDING
        });
        const bottomRight = editor.pageToScreen({
          x: block.bbox.x2 + BLOCK_PADDING,
          y: block.bbox.y2 + BLOCK_PADDING
        });

        const width = bottomRight.x - topLeft.x;
        const height = bottomRight.y - topLeft.y;

        // Skip blocks that are off-screen
        const viewportBounds = editor.getViewportScreenBounds();
        if (
          topLeft.x > viewportBounds.width ||
          topLeft.y > viewportBounds.height ||
          bottomRight.x < 0 ||
          bottomRight.y < 0
        ) {
          return null;
        }

        // Get border color based on state
        const borderColor = STATE_COLORS[block.state];

        // Extract a short display ID (e.g., "B1", "B2", etc.)
        const blockIndex = blocks.indexOf(block);
        const displayId = `B${blockIndex + 1}`;

        return (
          <div
            key={block.id}
            className="absolute pointer-events-none"
            style={{
              left: topLeft.x,
              top: topLeft.y,
              width: Math.max(width, 1),
              height: Math.max(height, 1),
              border: `2px solid ${borderColor}`,
              borderRadius: '4px',
              boxSizing: 'border-box',
            }}
          >
            {/* Block ID label */}
            <div
              style={{
                position: 'absolute',
                top: -20,
                left: 0,
                background: borderColor,
                color: 'white',
                fontSize: '11px',
                fontWeight: 'bold',
                padding: '2px 6px',
                borderRadius: '3px',
                fontFamily: 'system-ui, sans-serif',
                whiteSpace: 'nowrap',
              }}
            >
              {displayId}
            </div>
          </div>
        );
      })}
    </>
  );
}

// ============================================
// OCR OVERLAY COMPONENT
// ============================================
function OcrOverlayRenderer({ editor, blocks }: { editor: Editor; blocks: Block[] }) {
  const [, forceUpdate] = useState(0);

  // Force re-render when camera changes
  useEffect(() => {
    const unsubscribe = editor.store.listen(() => {
      forceUpdate((n) => n + 1);
    }, { scope: 'document' });

    return () => unsubscribe();
  }, [editor]);

  // Filter to blocks with OCR text or visual description
  const ocrBlocks = blocks.filter((b) =>
    (b.ocrText !== undefined && b.ocrText !== null && b.ocrText !== '') ||
    (b.visualDescription !== undefined && b.visualDescription !== null && b.visualDescription !== '')
  );

  // Debug: log OCR blocks
  useEffect(() => {
    const blocksWithContent = blocks.filter(b => b.ocrText !== undefined || b.visualDescription !== undefined);
    if (blocksWithContent.length > 0) {
      console.log('[OcrOverlay] Blocks with content:', blocksWithContent.map(b => ({
        id: b.id,
        contentType: b.contentType,
        ocrText: b.ocrText,
        visualDescription: b.visualDescription?.substring(0, 30) + '...',
      })));
    }
  }, [blocks]);

  if (ocrBlocks.length === 0) {
    return null;
  }

  console.log('[OcrOverlay] Rendering', ocrBlocks.length, 'labels');

  return (
    <>
      {ocrBlocks.map((block) => {
        // Position the label above the block
        const LABEL_MARGIN = 4; // pixels above the block
        const BLOCK_PADDING = 8; // same padding as block overlay

        const labelPos = editor.pageToScreen({
          x: block.bbox.x1 - BLOCK_PADDING,
          y: block.bbox.y1 - BLOCK_PADDING - LABEL_MARGIN,
        });

        // Skip labels that are off-screen
        const viewportBounds = editor.getViewportScreenBounds();
        if (labelPos.y < -50 || labelPos.y > viewportBounds.height + 50) {
          return null;
        }

        // Determine if this is a visual or math block
        const isVisual = block.contentType === 'visual';
        const isLowConfidence = !isVisual && block.ocrConfidence !== undefined && block.ocrConfidence < 0.5;

        // Get background color based on content type
        const backgroundColor = isVisual
          ? 'rgba(16, 185, 129, 0.9)' // Green for visual
          : isLowConfidence
            ? 'rgba(180, 80, 0, 0.9)' // Orange for low confidence math
            : 'rgba(0, 0, 0, 0.85)';   // Black for math

        return (
          <div
            key={`ocr-${block.id}`}
            className="absolute pointer-events-none"
            style={{
              left: labelPos.x,
              top: labelPos.y,
              transform: 'translateY(-100%)',
              maxWidth: isVisual ? '400px' : '300px',
              fontSize: '11px',
              background: backgroundColor,
              color: 'white',
              padding: isVisual ? '4px 8px' : '2px 6px',
              borderRadius: '4px',
              zIndex: 10,
              boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
              whiteSpace: isVisual ? 'normal' : 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={isVisual
              ? block.visualDescription
              : `Raw: ${block.ocrText}${block.ocrConfidence !== undefined ? ` (confidence: ${(block.ocrConfidence * 100).toFixed(1)}%)` : ''}`
            }
          >
            {isVisual ? (
              <>
                <span style={{ fontWeight: 500, marginRight: '4px' }}>[Visual]</span>
                <span style={{ opacity: 0.95 }}>
                  {block.visualDescription!.length > 100
                    ? block.visualDescription!.substring(0, 100) + '...'
                    : block.visualDescription}
                </span>
              </>
            ) : (
              <>
                <LatexLabel latex={block.ocrText!} />
                {isLowConfidence && <span style={{ opacity: 0.7, marginLeft: '4px', fontSize: '9px' }}>(low)</span>}
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

// ============================================
// PATCH STROKE SIZES (Match cell height)
// ============================================
// Default tldraw sizes are: s: 2, m: 3.5, l: 5, xl: 10
// We override them so default drawing height matches one cell (56px)
// These values represent the stroke thickness
(STROKE_SIZES as Record<string, number>).s = 2;
(STROKE_SIZES as Record<string, number>).m = 3.5;  // Default - good for cell-height strokes
(STROKE_SIZES as Record<string, number>).l = 5;
(STROKE_SIZES as Record<string, number>).xl = 8;

// ============================================
// PATCH FONT SIZES (Adjusted for notebook grid)
// ============================================
// Default tldraw font sizes are: s: 28, m: 48, l: 96, xl: 128
// One cell = 56px, so smallest text should fit within one cell
// These values represent the font size in canvas units
(FONT_SIZES as Record<string, number>).s = 48;    // Fits within one cell (56px)
(FONT_SIZES as Record<string, number>).m = 72;    // About 1.5 cells
(FONT_SIZES as Record<string, number>).l = 96;    // About 2 cells
(FONT_SIZES as Record<string, number>).xl = 128;  // About 2.5 cells

// ============================================
// ALL AVAILABLE COLORS (full palette for picker)
// ============================================
const ALL_COLORS = [
  'black', 'grey', 'light-violet', 'violet', 'blue', 'light-blue',
  'yellow', 'orange', 'green', 'light-green', 'light-red', 'red'
] as const;
type TLColor = typeof ALL_COLORS[number];

// Color hex values
const COLOR_MAP: Record<TLColor, string> = {
  'black': '#1d1d1d',
  'grey': '#9fa8b2',
  'light-violet': '#c9b2e4',
  'violet': '#9c7ce3',
  'blue': '#4263eb',
  'light-blue': '#4ba1f1',
  'yellow': '#f0c724',
  'orange': '#e87f33',
  'green': '#36b24d',
  'light-green': '#4cb05a',
  'light-red': '#f37070',
  'red': '#e03131',
};

// ============================================
// SIZE BUTTON COMPONENT (with dash icons)
// ============================================
const SIZES = ['s', 'm', 'l'] as const;
type SizeType = typeof SIZES[number];

// Dash thickness for each size
const SIZE_DASH_CONFIG: Record<SizeType, { width: number; height: number }> = {
  's': { width: 16, height: 1 },
  'm': { width: 18, height: 2 },
  'l': { width: 20, height: 3 },
};

const SizeButton = track(function SizeButton({ size }: { size: SizeType }) {
  const editor = useEditor();
  const currentSize = useValue('size', () => {
    return editor.getSharedStyles().getAsKnownValue(DefaultSizeStyle);
  }, [editor]);

  const isActive = currentSize === size;
  const dashConfig = SIZE_DASH_CONFIG[size];

  return (
    <button
      onClick={() => {
        editor.run(() => {
          editor.setStyleForNextShapes(DefaultSizeStyle, size);
          editor.setStyleForSelectedShapes(DefaultSizeStyle, size);
        });
      }}
      title={`Size ${size.toUpperCase()}`}
      style={{
        width: '32px',
        height: '32px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '6px',
        border: isActive ? '1.5px solid #888' : '1.5px solid transparent',
        background: 'transparent',
        cursor: 'pointer',
      }}
    >
      <div
        style={{
          width: `${dashConfig.width}px`,
          height: `${dashConfig.height}px`,
          backgroundColor: '#1d1d1d',
          borderRadius: '1px',
        }}
      />
    </button>
  );
});

// ============================================
// COLOR SLOT COMPONENT (3 slots in toolbar)
// ============================================
const ColorSlot = track(function ColorSlot({
  slotIndex,
  slotColor,
  onOpenPicker,
  isPickerOpen,
}: {
  slotIndex: number;
  slotColor: TLColor;
  onOpenPicker: (slotIndex: number) => void;
  isPickerOpen: boolean;
}) {
  const editor = useEditor();
  const currentColor = useValue('color', () => {
    return editor.getSharedStyles().getAsKnownValue(DefaultColorStyle);
  }, [editor]);

  const isActive = currentColor === slotColor;

  const handleClick = () => {
    if (isActive) {
      // Already selected - open picker to change this slot's color
      onOpenPicker(slotIndex);
    } else {
      // Select this color
      editor.run(() => {
        editor.setStyleForNextShapes(DefaultColorStyle, slotColor);
        editor.setStyleForSelectedShapes(DefaultColorStyle, slotColor);
      });
    }
  };

  return (
    <button
      onClick={handleClick}
      title={isActive ? 'Click to change color' : slotColor}
      style={{
        width: '22px',
        height: '22px',
        borderRadius: '50%',
        backgroundColor: COLOR_MAP[slotColor],
        border: isActive ? '1.5px solid #888' : '1.5px solid transparent',
        cursor: 'pointer',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Dropdown arrow indicator when active */}
      {isActive && (
        <svg
          width="8"
          height="4"
          viewBox="0 0 8 4"
          style={{
            position: 'absolute',
            bottom: '6px',
            left: '50%',
            transform: 'translateX(-50%)',
          }}
        >
          <path
            d="M1 0.5L4 3.5L7 0.5"
            stroke="white"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      )}
    </button>
  );
});

// ============================================
// SHAPE ICONS (SVG components for consistent styling)
// ============================================
const ShapeIcons = {
  rectangle: () => (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <rect x="3" y="5" width="14" height="10" rx="1" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  ),
  ellipse: () => (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <ellipse cx="10" cy="10" rx="7" ry="5" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  ),
  triangle: () => (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <path d="M10 3L17 17H3L10 3Z" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
    </svg>
  ),
  diamond: () => (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
      <path d="M10 2L18 10L10 18L2 10L10 2Z" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
    </svg>
  ),
};

// ============================================
// SHAPE DROPDOWN COMPONENT (with overlapping shapes icon)
// ============================================
const ShapeDropdown = track(function ShapeDropdown() {
  const editor = useEditor();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentGeo = useValue('geo', () => {
    return editor.getSharedStyles().getAsKnownValue(GeoShapeGeoStyle);
  }, [editor]);

  const isGeoTool = useValue('is geo tool', () => {
    return editor.getCurrentToolId() === 'geo';
  }, [editor]);

  const shapes = [
    { id: 'rectangle', title: 'Rectangle', Icon: ShapeIcons.rectangle },
    { id: 'ellipse', title: 'Ellipse', Icon: ShapeIcons.ellipse },
    { id: 'triangle', title: 'Triangle', Icon: ShapeIcons.triangle },
    { id: 'diamond', title: 'Diamond', Icon: ShapeIcons.diamond },
  ];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectShape = (shapeId: string) => {
    editor.setCurrentTool('geo');
    editor.run(() => {
      editor.setStyleForNextShapes(GeoShapeGeoStyle, shapeId as any);
    });
    setIsOpen(false);
  };

  // Overlapping shapes icon (Venn diagram style - three shapes from different directions)
  const OverlappingShapesIcon = () => (
    <svg width="20" height="18" viewBox="0 0 20 18" fill="none">
      {/* Circle (top) */}
      <circle
        cx="10"
        cy="5"
        r="4"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="var(--color-panel, white)"
      />
      {/* Rectangle (bottom-left) */}
      <rect
        x="1"
        y="8"
        width="8"
        height="6"
        rx="0.5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="var(--color-panel, white)"
      />
      {/* Triangle (bottom-right) */}
      <path
        d="M14 8L19 16H9L14 8Z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="var(--color-panel, white)"
        strokeLinejoin="round"
      />
    </svg>
  );

  return (
    <div ref={dropdownRef} style={{ position: 'relative' }}>
      <button
        className={`tlui-toolbar__button ${isGeoTool ? 'tlui-toolbar__button--active' : ''}`}
        onClick={() => setIsOpen(!isOpen)}
        title="Shapes"
        style={{
          padding: '8px',
          background: isGeoTool ? 'var(--color-selected)' : 'transparent',
          borderRadius: '6px',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
          color: 'var(--color-text)',
        }}
      >
        <OverlappingShapesIcon />
        <svg width="8" height="5" viewBox="0 0 8 5" style={{ marginLeft: '2px' }}>
          <path d="M1 1L4 4L7 1" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </svg>
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            bottom: '100%',
            left: '50%',
            transform: 'translateX(-50%)',
            marginBottom: '8px',
            background: 'var(--color-panel)',
            borderRadius: '8px',
            boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
            padding: '8px',
            display: 'flex',
            gap: '4px',
            zIndex: 1000,
          }}
        >
          {shapes.map((shape) => (
            <button
              key={shape.id}
              onClick={() => selectShape(shape.id)}
              title={shape.title}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '6px',
                border: 'none',
                background: currentGeo === shape.id ? 'var(--color-selected)' : 'transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-text)',
              }}
            >
              <shape.Icon />
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

// ============================================
// COLOR PICKER POPUP (shows all colors in a grid)
// ============================================
function ColorPickerPopup({
  onSelect,
  onClose,
  currentSlotColor,
}: {
  onSelect: (color: TLColor) => void;
  onClose: () => void;
  currentSlotColor: TLColor;
}) {
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  // Arrange colors in rows of 4
  const colorRows = [
    ['black', 'grey', 'light-violet', 'violet'],
    ['blue', 'light-blue', 'yellow', 'orange'],
    ['green', 'light-green', 'light-red', 'red'],
  ] as TLColor[][];

  return (
    <div
      ref={popupRef}
      style={{
        position: 'absolute',
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-50%)',
        marginBottom: '8px',
        background: 'var(--color-panel)',
        borderRadius: '8px',
        boxShadow: '0 2px 10px rgba(0,0,0,0.2)',
        padding: '8px',
        zIndex: 1000,
      }}
    >
      {colorRows.map((row, rowIndex) => (
        <div key={rowIndex} style={{ display: 'flex', gap: '6px', marginBottom: rowIndex < colorRows.length - 1 ? '6px' : '0' }}>
          {row.map((color) => (
            <button
              key={color}
              onClick={() => {
                onSelect(color);
                onClose();
              }}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                backgroundColor: COLOR_MAP[color],
                border: currentSlotColor === color ? '2px solid #666' : '1px solid rgba(0,0,0,0.1)',
                cursor: 'pointer',
              }}
              title={color}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// ============================================
// CUSTOM UNIFIED TOOLBAR
// ============================================
const CustomToolbarContent = track(function CustomToolbarContent() {
  const editor = useEditor();
  // 3 color slots - user can change each slot's color
  const [colorSlots, setColorSlots] = useState<TLColor[]>(['black', 'blue', 'red']);
  const [activePickerSlot, setActivePickerSlot] = useState<number | null>(null);
  const colorButtonsRef = useRef<HTMLDivElement>(null);

  const handleOpenPicker = (slotIndex: number) => {
    setActivePickerSlot(slotIndex);
  };

  const handleColorSelect = (color: TLColor) => {
    if (activePickerSlot !== null) {
      // Update the slot with the new color
      const newSlots = [...colorSlots];
      newSlots[activePickerSlot] = color;
      setColorSlots(newSlots);

      // Also set this as the current color
      editor.run(() => {
        editor.setStyleForNextShapes(DefaultColorStyle, color);
        editor.setStyleForSelectedShapes(DefaultColorStyle, color);
      });
    }
    setActivePickerSlot(null);
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', paddingRight: '8px' }}>
      {/* Tools */}
      <SelectToolbarItem />
      <HandToolbarItem />
      <DrawToolbarItem />
      <EraserToolbarItem />
      <TextToolbarItem />
      <ShapeDropdown />

      {/* Separator */}
      <div style={{ width: '1px', height: '24px', background: 'var(--color-divider)', margin: '0 8px' }} />

      {/* Sizes */}
      <SizeButton size="s" />
      <SizeButton size="m" />
      <SizeButton size="l" />

      {/* Separator */}
      <div style={{ width: '1px', height: '24px', background: 'var(--color-divider)', margin: '0 4px' }} />

      {/* Colors */}
      <div ref={colorButtonsRef} style={{ display: 'flex', alignItems: 'center', gap: '4px', position: 'relative' }}>
        {colorSlots.map((slotColor, index) => (
          <ColorSlot
            key={index}
            slotIndex={index}
            slotColor={slotColor}
            onOpenPicker={handleOpenPicker}
            isPickerOpen={activePickerSlot === index}
          />
        ))}

        {activePickerSlot !== null && (
          <ColorPickerPopup
            onSelect={handleColorSelect}
            onClose={() => setActivePickerSlot(null)}
            currentSlotColor={colorSlots[activePickerSlot]}
          />
        )}
      </div>
    </div>
  );
});

const CustomToolbar = memo(function CustomToolbar() {
  return (
    <DefaultToolbar>
      <CustomToolbarContent />
    </DefaultToolbar>
  );
});

// ============================================
// CUSTOM COMPONENTS
// ============================================
const components: TLComponents = {
  Background: NotebookBackground,
  Toolbar: CustomToolbar,
  StylePanel: null, // Hide the right-side style panel
  Minimap: null, // Hide the minimap/scale map in bottom left corner
  MainMenu: null, // Hide the main menu in top left corner
  PageMenu: null, // Hide page menu
  NavigationPanel: null, // Hide navigation panel (zoom controls)
  ActionsMenu: null, // Hide actions menu
  QuickActions: null, // Hide quick actions
  HelperButtons: null, // Hide keyboard shortcuts button (N) in bottom left
  HelpMenu: null, // Hide help menu
  DebugMenu: null, // Hide debug menu
  DebugPanel: null, // Hide debug panel
  ZoomMenu: null, // Hide zoom menu
  MenuPanel: null, // Hide menu panel
  SharePanel: null, // Hide share panel
};

// ============================================
// MAIN WHITEBOARD COMPONENT
// ============================================
export default function Whiteboard() {
  const [editor, setEditor] = useState<Editor | null>(null);
  const { blocks, setBlocks, blocksRef } = useBlockParser(editor);
  const [isOcrRunning, setIsOcrRunning] = useState(false);

  // OCR click handler - processes blocks with state 'changed'
  // Uses Mathpix for math, Gemini for visuals (graphs/charts)
  const handleOcrClick = useCallback(async () => {
    if (!editor || isOcrRunning) return;

    const currentBlocks = blocksRef.current;
    const changedBlocks = currentBlocks.filter(b => b.state === 'changed');

    if (changedBlocks.length === 0) {
      console.log('[OCR] No changed blocks to process');
      return;
    }

    setIsOcrRunning(true);
    console.log(`[OCR] Starting OCR for ${changedBlocks.length} changed blocks`);

    try {
      let canvas: HTMLCanvasElement;
      let bounds: { minX: number; minY: number };
      
      try {
        const result = await exportCurrentPageAsCanvas(editor);
        canvas = result.canvas;
        bounds = result.bounds;
      } catch (exportError) {
        // Handle tainted canvas error gracefully
        const errorMessage = exportError instanceof Error ? exportError.message : String(exportError);
        if (errorMessage.includes('tainted') || errorMessage.includes('toDataURL')) {
          console.warn('[OCR] Canvas is tainted (cross-origin resources). Skipping OCR but marking blocks as processed.');
          // Mark all changed blocks as 'old' without OCR data
          const updatedBlocks = currentBlocks.map(block => {
            if (block.state === 'changed') {
              return { ...block, state: 'old' as const };
            }
            return block;
          });
          blocksRef.current = updatedBlocks;
          setBlocks(updatedBlocks);
          return;
        }
        throw exportError;
      }

      const blockUpdates = new Map<string, Block>();

      for (const block of changedBlocks) {
        console.log(`[OCR] Processing block ${block.id}...`);

        try {
          // Mathpix handles math, falls back to Gemini for visuals
          const result = await runMathpixOcrForBlock(canvas, block, bounds);

          const updated: Block = {
            ...block,
            state: 'old',
            ocrText: result.latex ?? block.ocrText,
            ocrConfidence: result.confidence ?? block.ocrConfidence,
            lastOcrVersion: (result.latex || result.visualDescription) ? block.version : block.lastOcrVersion,
            contentType: result.contentType ?? block.contentType,
            visualDescription: result.visualDescription ?? block.visualDescription,
          };

          if (result.error) {
            console.warn(`[OCR] Error for block ${block.id}:`, result.error);
          } else if (result.contentType === 'visual') {
            console.log(`[OCR] Block ${block.id} - visual:`, result.visualDescription?.substring(0, 50) + '...');
          } else if (result.latex) {
            console.log(`[OCR] Block ${block.id} - math:`, result.latex);
          }

          blockUpdates.set(block.id, updated);
        } catch (blockError) {
          console.warn(`[OCR] Failed to process block ${block.id}:`, blockError);
          // Mark block as old even if OCR failed
          blockUpdates.set(block.id, { ...block, state: 'old' });
        }
      }

      const updatedBlocks = currentBlocks.map(block =>
        blockUpdates.get(block.id) ?? block
      );

      blocksRef.current = updatedBlocks;
      setBlocks(updatedBlocks);

      console.log('[OCR] Complete! Processed', changedBlocks.length, 'blocks');
    } catch (error) {
      console.error('[OCR] Error:', error);
    } finally {
      setIsOcrRunning(false);
    }
  }, [editor, isOcrRunning, blocksRef, setBlocks]);

  const handleMount = useCallback((ed: Editor) => {
    setEditor(ed);
    
    // Expose editor to window for debugging
    (window as any).editor = ed;

    // Register handler for shape changes - filter points in real-time
    const removeChangeHandler = ed.sideEffects.registerAfterChangeHandler(
      'shape',
      (prev, next) => {
        if (next.type === 'draw') {
          const drawShape = next as TLDrawShape;
          const constrained = constrainDrawShape(drawShape);
          if (constrained !== drawShape) {
            setTimeout(() => {
              ed.updateShape(constrained as TLShapePartial);
            }, 0);
          }
          return;
        }

        if (prev.x === next.x && prev.y === next.y) {
          return;
        }

        let constrained: TLShape = next;

        switch (next.type) {
          case 'geo':
            constrained = constrainGeoShape(next as TLGeoShape);
            break;
          default:
            constrained = constrainGenericShape(next);
        }

        if (constrained !== next) {
          setTimeout(() => {
            ed.updateShape(constrained as TLShapePartial);
          }, 0);
        }
      }
    );

    // Prevent camera from moving too far and limit zoom out
    // This intercepts camera changes BEFORE they happen
    const removeCameraHandler = ed.sideEffects.registerBeforeChangeHandler(
      'camera',
      (_prev, next) => {
        const viewportBounds = ed.getViewportScreenBounds();
        let zoom = next.z;
        let newY = next.y;

        // === Zoom constraint ===
        // Minimum zoom: notebook should not be smaller than 40% of viewport width
        const minZoom = viewportBounds.width / (PAGE_WIDTH * 2.5);
        const maxZoom = 2; // Limit max zoom to 200%
        
        if (zoom < minZoom) {
          zoom = minZoom;
        }
        if (zoom > maxZoom) {
          zoom = maxZoom;
        }

        // === Vertical constraint (allow TOP_MARGIN above first page) ===
        const viewportTopY = -newY / zoom;
        if (viewportTopY < -TOP_MARGIN) {
          newY = TOP_MARGIN * zoom;
        }

        // === Horizontal constraint: ALWAYS keep notebook centered ===
        // In tldraw, screen coordinates are: screenX = (pageX + camera.x) * zoom
        // To center pageX=0 at screen center: viewportWidth/2 = (0 + camera.x) * zoom
        // Solving for camera.x: camera.x = viewportWidth / (2 * zoom)
        const centeredCameraX = viewportBounds.width / (2 * zoom);

        // Always return modified camera with centered X
        return {
          ...next,
          x: centeredCameraX, // ALWAYS center horizontally
          y: newY,
          z: zoom,
        };
      }
    );

    // === Keyboard shortcuts for zoom (Cmd/Ctrl + and -) ===
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifierKey = isMac ? e.metaKey : e.ctrlKey;
      
      if (!modifierKey) return;

      // Zoom in: Cmd/Ctrl + '+' or Cmd/Ctrl + '='
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        const camera = ed.getCamera();
        const viewportBounds = ed.getViewportScreenBounds();
        const maxZoom = 2;
        const newZoom = Math.min(camera.z * 1.2, maxZoom);
        
        // Keep notebook centered: camera.x = viewportWidth / (2 * zoom)
        ed.setCamera({
          x: viewportBounds.width / (2 * newZoom),
          y: camera.y * (newZoom / camera.z),
          z: newZoom,
        });
      }
      
      // Zoom out: Cmd/Ctrl + '-'
      if (e.key === '-') {
        e.preventDefault();
        const camera = ed.getCamera();
        const viewportBounds = ed.getViewportScreenBounds();
        const minZoom = viewportBounds.width / (2 * PAGE_WIDTH);
        const newZoom = Math.max(camera.z / 1.2, minZoom);
        
        // Keep notebook centered: camera.x = viewportWidth / (2 * zoom)
        ed.setCamera({
          x: viewportBounds.width / (2 * newZoom),
          y: camera.y * (newZoom / camera.z),
          z: newZoom,
        });
      }
      
      // Reset zoom: Cmd/Ctrl + 0
      if (e.key === '0') {
        e.preventDefault();
        const viewportBounds = ed.getViewportScreenBounds();
        
        // At zoom=1, center is viewportWidth/2
        ed.setCamera({
          x: viewportBounds.width / 2,
          y: 0,
          z: 1,
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Handle window resize to recenter notebook
    const handleResize = () => {
      const viewportBounds = ed.getViewportScreenBounds();
      const camera = ed.getCamera();
      const minZoom = viewportBounds.width / (2 * PAGE_WIDTH);
      
      // If zoom is below minimum after resize, adjust it
      if (camera.z < minZoom) {
        ed.setCamera({
          x: viewportBounds.width / (2 * minZoom),
          y: camera.y,
          z: minZoom,
        });
      } else {
        // Just recenter horizontally: camera.x = viewportWidth / (2 * zoom)
        ed.setCamera({
          x: viewportBounds.width / (2 * camera.z),
          y: camera.y,
          z: camera.z,
        });
      }
    };

    window.addEventListener('resize', handleResize);

    // Center camera on first page (starting position)
    // Start zoomed out so user can see more of the page
    const viewportBounds = ed.getViewportScreenBounds();
    const initialZoom = 0.5; // Start at 50% zoom for better overview
    ed.setCamera({
      x: viewportBounds.width / (2 * initialZoom),
      y: 0, // Start at top of first page
      z: initialZoom,
    });

    // Set default brush size to small
    ed.setStyleForNextShapes(DefaultSizeStyle, 's');

    // Cleanup
    return () => {
      removeChangeHandler();
      removeCameraHandler();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div className="w-screen h-screen fixed inset-0">
      <Tldraw
        onMount={handleMount}
        components={components}
        shapeUtils={[LatexShapeUtil]}
        inferDarkMode={false}
        overrides={{
          tools: (_editor, tools) => {
            // Remove the note and arrow tools
            const { note, arrow, ...rest } = tools;
            return rest;
          },
        }}
      />

      {/* OCR Button */}
      <button
        onClick={handleOcrClick}
        disabled={isOcrRunning || !editor}
        className="absolute top-2 right-3 z-50"
        style={{
          padding: '6px 12px',
          background: isOcrRunning ? '#6b7280' : '#3b82f6',
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: isOcrRunning ? 'not-allowed' : 'pointer',
          fontSize: '12px',
          fontWeight: 500,
          boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
          transition: 'background 0.2s',
        }}
        title="Run OCR on all detected blocks"
      >
        {isOcrRunning ? (
          <>
            <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
              <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            Processing...
          </>
        ) : (
          <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M7 7h3v3H7zM14 7h3v3h-3zM7 14h3v3H7zM14 14h3v3h-3z" />
            </svg>
            OCR
          </>
        )}
      </button>

      {/* AI Prompt Bar */}
      <AiPromptBar editor={editor} blocks={blocks} onRunOcr={handleOcrClick} />

      {/* Block visualization overlay */}
      {editor && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <BlockOverlayRenderer editor={editor} blocks={blocks} />
          <OcrOverlayRenderer editor={editor} blocks={blocks} />
        </div>
      )}
    </div>
  );
}
