import { Editor } from 'tldraw';
import { Block, BBox, BlockContentType } from './useBlockParser';

// ============================================
// TYPES
// ============================================
export type OcrResult = {
  latex?: string;
  confidence?: number;
  error?: string;
  info?: string; // Informational message (e.g., "Content not found" - not an error)
  contentType?: BlockContentType;      // Type of content detected
  visualDescription?: string;          // Description from Gemini for visual content
};

// ============================================
// IMAGE EXPORT - FULL PAGE
// ============================================

/**
 * Export the current page as a canvas element.
 * Returns both the canvas and the bounds info for coordinate conversion.
 *
 * IMPORTANT: This now includes ALL shapes (including AI-generated latex labels).
 * We strip external font references to prevent canvas tainting.
 * This allows OCR to see the rendered text from AI labels.
 */
export async function exportCurrentPageAsCanvas(editor: Editor): Promise<{
  canvas: HTMLCanvasElement;
  bounds: { minX: number; minY: number; width: number; height: number };
}> {
  // Get ALL shapes on the current page (including AI-generated shapes)
  // We include AI shapes so OCR can see rendered latex labels
  const allShapes = editor.getCurrentPageShapes();

  // Filter to only relevant shape types (exclude decorative AI annotations like highlights)
  const excludedAiPrefixes = ['ai-highlight', 'ai-arrow', 'ai-circle', 'ai-underline', 'ai-box', 'ai-region'];
  const shapes = allShapes.filter(shape => {
    const shapeId = shape.id as string;
    // Exclude decorative AI annotations but KEEP ai-latex labels
    for (const prefix of excludedAiPrefixes) {
      if (shapeId.includes(prefix)) return false;
    }
    return true;
  });

  if (shapes.length === 0) {
    throw new Error('No shapes to export');
  }

  // Calculate the bounding box of all shapes
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const shape of shapes) {
    const shapeBounds = editor.getShapePageBounds(shape.id);
    if (shapeBounds) {
      minX = Math.min(minX, shapeBounds.x);
      minY = Math.min(minY, shapeBounds.y);
      maxX = Math.max(maxX, shapeBounds.x + shapeBounds.w);
      maxY = Math.max(maxY, shapeBounds.y + shapeBounds.h);
    }
  }

  const bounds = {
    minX,
    minY,
    width: maxX - minX,
    height: maxY - minY,
  };

  // Get all shape IDs (including ai-latex labels)
  const shapeIds = shapes.map(s => s.id);

  console.log(`[Canvas Export] Exporting ${shapeIds.length} shapes (including AI labels)`);

  // Use tldraw's getSvgString to get SVG of all shapes
  const svgResult = await editor.getSvgString(shapeIds, {
    scale: 1,
    background: true,
  });

  if (!svgResult) {
    throw new Error('Failed to generate SVG');
  }

  let { svg, width, height } = svgResult;

  // Remove external font references that cause canvas tainting
  // This strips @font-face rules and external href/xlink:href URLs
  svg = svg.replace(/@font-face\s*\{[^}]*\}/g, '');
  svg = svg.replace(/href="https?:\/\/[^"]*"/g, 'href=""');
  svg = svg.replace(/xlink:href="https?:\/\/[^"]*"/g, 'xlink:href=""');

  // Convert SVG to canvas
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Set crossOrigin to prevent canvas tainting
    img.crossOrigin = 'anonymous';
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to get canvas context'));
        return;
      }

      // Fill with white background
      ctx.fillStyle = '#fefefa';
      ctx.fillRect(0, 0, width, height);

      // Draw the SVG
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);

      resolve({ canvas, bounds });
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load SVG image'));
    };

    img.src = url;
  });
}

// ============================================
// CROP BLOCK FROM CANVAS
// ============================================

/**
 * Crop a specific block region from the full page canvas.
 * Returns a data URL of just that block's content.
 */
export function cropBlockFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  block: Block,
  bounds: { minX: number; minY: number },
  padding: number = 30  // Increased padding to capture more context
): string {
  // Convert block bbox to image coordinates (relative to the exported image)
  const x1 = block.bbox.x1 - bounds.minX;
  const y1 = block.bbox.y1 - bounds.minY;
  const x2 = block.bbox.x2 - bounds.minX;
  const y2 = block.bbox.y2 - bounds.minY;

  // Add padding and clamp to canvas bounds
  const cropX = Math.max(0, Math.floor(x1 - padding));
  const cropY = Math.max(0, Math.floor(y1 - padding));
  const cropWidth = Math.min(
    sourceCanvas.width - cropX,
    Math.ceil(x2 - x1 + padding * 2)
  );
  const cropHeight = Math.min(
    sourceCanvas.height - cropY,
    Math.ceil(y2 - y1 + padding * 2)
  );

  console.log(`[Crop] Block ${block.id}:`, {
    blockBBox: block.bbox,
    imageCoords: { x1, y1, x2, y2 },
    crop: { cropX, cropY, cropWidth, cropHeight },
  });

  // Create a new canvas for the cropped region
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cropWidth;
  croppedCanvas.height = cropHeight;
  const ctx = croppedCanvas.getContext('2d');

  if (!ctx) {
    throw new Error('Failed to get cropped canvas context');
  }

  // Fill with white background
  ctx.fillStyle = '#fefefa';
  ctx.fillRect(0, 0, cropWidth, cropHeight);

  // Draw the cropped region from the source canvas
  ctx.drawImage(
    sourceCanvas,
    cropX, cropY, cropWidth, cropHeight, // Source rectangle
    0, 0, cropWidth, cropHeight          // Destination rectangle
  );

  // Return as data URL - wrap in try-catch for tainted canvas errors
  try {
    return croppedCanvas.toDataURL('image/png');
  } catch (error) {
    console.error('[Crop] Canvas tainted, cannot export:', error);
    // Return a placeholder or throw a more descriptive error
    throw new Error('Canvas is tainted - cannot export image. This may be due to cross-origin resources.');
  }
}

// ============================================
// OCR API CALL
// ============================================

/**
 * Call the OCR API with a cropped image (no region parameter needed).
 * @param src - The cropped block data URL (base64 PNG)
 * @returns OCR result with latex, confidence, or error
 */
export async function runOcrForImage(src: string): Promise<OcrResult> {
  try {
    console.log('[Mathpix] Sending cropped image to OCR...');

    const response = await fetch('/api/ocr', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ src }), // No region - we're sending pre-cropped image
    });

    const responseText = await response.text();
    console.log('[Mathpix] API response status:', response.status);

    if (!response.ok) {
      let errorData: { error?: string } = {};
      try {
        errorData = JSON.parse(responseText);
      } catch {
        // ignore parse error
      }
      console.error('[Mathpix] API error:', errorData.error || response.status);
      return {
        error: errorData.error || `API error: ${response.status}`,
      };
    }

    let data: { latex?: string; confidence?: number; error?: string; info?: string };
    try {
      data = JSON.parse(responseText);
    } catch {
      console.error('[Mathpix] Failed to parse response');
      return { error: 'Failed to parse API response' };
    }

    if (data.error) {
      console.error('[Mathpix] API returned error:', data.error);
      return { error: data.error };
    }

    // Handle "soft" errors (info field) - no recognizable content
    if (data.info) {
      console.log('[Mathpix] No content recognized:', data.info);
      return {
        latex: undefined,
        confidence: 0,
        info: data.info,
      };
    }

    console.log('[Mathpix] OCR result:', { latex: data.latex, confidence: data.confidence });

    return {
      latex: data.latex || undefined,
      confidence: data.confidence,
    };
  } catch (error) {
    console.error('[Mathpix] OCR request failed:', error);
    return {
      error: error instanceof Error ? error.message : 'Network error',
    };
  }
}

// Minimum dimensions for a block to be sent to OCR (in pixels)
const MIN_BLOCK_WIDTH = 10;
const MIN_BLOCK_HEIGHT = 10;

// Confidence threshold below which Mathpix results are considered unreliable
// and we should fall back to Gemini OCR
// Lowered to 0.25 to allow chemistry formulas which may have lower confidence
const LOW_CONFIDENCE_THRESHOLD = 0.25;

/**
 * Call Gemini Vision API to describe visual content (graphs/charts).
 */
async function getVisualDescriptionFromGemini(imageDataUrl: string): Promise<{
  description?: string;
  error?: string;
}> {
  try {
    console.log('[Gemini] Requesting visual description...');

    const response = await fetch('/api/vision', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ imageDataUrl }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('[Gemini] API error:', data.error);
      return { error: data.error || `API error: ${response.status}` };
    }

    console.log('[Gemini] Description received:', data.description?.substring(0, 100) + '...');
    return { description: data.description };
  } catch (error) {
    console.error('[Gemini] Request failed:', error);
    return { error: error instanceof Error ? error.message : 'Network error' };
  }
}

/**
 * Call Gemini OCR API to extract LaTeX from images.
 * Used as fallback when Mathpix has low confidence.
 */
async function getOcrFromGemini(imageDataUrl: string): Promise<{
  latex?: string;
  error?: string;
}> {
  try {
    console.log('[Gemini OCR] Requesting OCR fallback...');

    const response = await fetch('/api/gemini-ocr', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ imageDataUrl }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('[Gemini OCR] API error:', data.error);
      return { error: data.error || `API error: ${response.status}` };
    }

    console.log('[Gemini OCR] Result:', data.latex ? `LaTeX received (${data.latex.length} chars)` : 'No LaTeX');
    return { latex: data.latex || undefined };
  } catch (error) {
    console.error('[Gemini OCR] Request failed:', error);
    return { error: error instanceof Error ? error.message : 'Network error' };
  }
}

/**
 * Check if Mathpix result looks like it might be from a graph (axis labels, coordinates).
 * This helps us decide whether to also run visual description.
 */
function looksLikeGraphLabels(latex: string): boolean {
  // Graph indicators:
  // - Very short result (just numbers like "1 2 3" or "x y")
  // - Only contains numbers, variables (x, y), and basic operators
  // - Contains axis-like patterns
  const trimmed = latex.trim();

  // If it's very short (less than 20 chars) and mostly numbers/variables
  if (trimmed.length < 20) {
    // Check if it's just simple numbers/letters that look like axis labels
    const cleaned = trimmed.replace(/[\\{}\s,.-]/g, '');
    const isSimple = /^[0-9xyXY]+$/.test(cleaned);
    if (isSimple) return true;
  }

  // Check for patterns like "0 1 2 3" or "-1 0 1 2" (axis tick labels)
  const axisPattern = /^[-\d\s\\,]+$/;
  if (axisPattern.test(trimmed)) return true;

  // Check for coordinate patterns like "(0,0)" or "x" "y" axis labels
  if (/^\(?[xy]\)?$/i.test(trimmed) || /^\(?\s*-?\d+\s*,\s*-?\d+\s*\)?$/.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Run OCR for a single block by cropping it from the source canvas.
 * First tries Mathpix for math recognition.
 * If Mathpix has very low confidence, falls back to Gemini 2.5 Flash Lite for OCR.
 * If Mathpix fails to extract LaTeX entirely OR the result looks like graph axis labels,
 * also runs Gemini visual description to get the graph equation.
 */
export async function runMathpixOcrForBlock(
  sourceCanvas: HTMLCanvasElement,
  block: Block,
  bounds: { minX: number; minY: number }
): Promise<OcrResult> {
  try {
    // Check if block is large enough to be worth processing
    const blockWidth = block.bbox.x2 - block.bbox.x1;
    const blockHeight = block.bbox.y2 - block.bbox.y1;

    if (blockWidth < MIN_BLOCK_WIDTH || blockHeight < MIN_BLOCK_HEIGHT) {
      console.log(`[OCR] Block ${block.id} too small (${blockWidth}x${blockHeight}px), skipping`);
      return {
        latex: undefined,
        confidence: 0,
        info: 'Block too small to process',
        contentType: 'unknown',
      };
    }

    // Crop just this block from the full page canvas
    const croppedDataUrl = cropBlockFromCanvas(sourceCanvas, block, bounds);

    console.log(`[OCR] Sending cropped block ${block.id} to Mathpix`);

    // First, try Mathpix for math recognition
    const mathpixResult = await runOcrForImage(croppedDataUrl);

    // If Mathpix successfully extracted LaTeX, check confidence
    if (mathpixResult.latex && mathpixResult.latex.trim().length > 0) {
      const confidence = mathpixResult.confidence ?? 0;

      // If confidence is very low, fall back to Gemini OCR
      if (confidence < LOW_CONFIDENCE_THRESHOLD) {
        console.log(`[OCR] Block ${block.id}: Mathpix confidence too low (${confidence.toFixed(2)} < ${LOW_CONFIDENCE_THRESHOLD}), falling back to Gemini OCR...`);

        const geminiOcrResult = await getOcrFromGemini(croppedDataUrl);

        if (geminiOcrResult.latex && geminiOcrResult.latex.trim().length > 0) {
          console.log(`[OCR] Block ${block.id}: Gemini OCR fallback succeeded`);
          return {
            latex: geminiOcrResult.latex,
            confidence: 0.7, // Assign reasonable confidence for Gemini results
            contentType: 'math',
            info: `Gemini OCR fallback (Mathpix confidence was ${confidence.toFixed(2)})`,
          };
        } else {
          // Gemini OCR also failed, use Mathpix result anyway
          console.log(`[OCR] Block ${block.id}: Gemini OCR fallback failed, using low-confidence Mathpix result`);
          return {
            ...mathpixResult,
            contentType: 'math',
            info: `Low confidence: ${confidence.toFixed(2)}`,
          };
        }
      }

      // Check if the result looks like graph axis labels
      // If so, also get visual description to capture the graph equation
      if (looksLikeGraphLabels(mathpixResult.latex)) {
        console.log(`[OCR] Block ${block.id}: Mathpix result looks like graph axis labels ("${mathpixResult.latex}"), getting visual description...`);

        const geminiVisualResult = await getVisualDescriptionFromGemini(croppedDataUrl);

        if (geminiVisualResult.description) {
          console.log(`[OCR] Block ${block.id}: Got graph description with equation`);
          return {
            latex: undefined, // Don't use the axis labels as the main content
            confidence: 0,
            contentType: 'visual',
            visualDescription: geminiVisualResult.description,
          };
        }
      }

      // Confidence is acceptable, return Mathpix result
      console.log(`[OCR] Block ${block.id}: Mathpix succeeded with LaTeX (confidence: ${confidence.toFixed(2)})`);
      return {
        ...mathpixResult,
        contentType: 'math',
      };
    }

    // If Mathpix failed or returned no LaTeX, try Gemini OCR first
    // Chemistry formulas with arrows may trigger "geometry problems" in Mathpix
    // but Gemini can often recognize them correctly
    const isSoftFailure = mathpixResult.info && !mathpixResult.error;

    if (isSoftFailure || !mathpixResult.latex) {
      console.log(`[OCR] Block ${block.id}: Mathpix couldn't extract LaTeX (${mathpixResult.info || 'no result'}), trying Gemini OCR...`);

      // First, try Gemini OCR - it can handle chemistry and other formulas
      const geminiOcrResult = await getOcrFromGemini(croppedDataUrl);

      if (geminiOcrResult.latex && geminiOcrResult.latex.trim().length > 0) {
        console.log(`[OCR] Block ${block.id}: Gemini OCR succeeded`);
        return {
          latex: geminiOcrResult.latex,
          confidence: 0.7,
          contentType: 'math',
          info: 'Gemini OCR (Mathpix failed)',
        };
      }

      // If Gemini OCR also failed, fall back to visual description
      console.log(`[OCR] Block ${block.id}: Gemini OCR failed, trying visual description...`);
      const geminiVisualResult = await getVisualDescriptionFromGemini(croppedDataUrl);

      if (geminiVisualResult.description) {
        console.log(`[OCR] Block ${block.id}: Gemini succeeded with visual description`);
        return {
          latex: undefined,
          confidence: 0,
          contentType: 'visual',
          visualDescription: geminiVisualResult.description,
        };
      } else {
        // Both Mathpix and Gemini failed completely
        console.log(`[OCR] Block ${block.id}: All OCR methods failed`);
        return {
          latex: undefined,
          confidence: 0,
          contentType: 'unknown',
          info: mathpixResult.info || 'Could not recognize content',
        };
      }
    }

    // If there was a hard error from Mathpix, return it
    return {
      ...mathpixResult,
      contentType: 'unknown',
    };
  } catch (error) {
    console.error(`[OCR] Error processing block ${block.id}:`, error);
    return {
      error: error instanceof Error ? error.message : 'Failed to crop block',
      contentType: 'unknown',
    };
  }
}
