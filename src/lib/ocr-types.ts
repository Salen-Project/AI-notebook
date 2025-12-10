/**
 * Shared types for OCR results.
 * These types are used by both Mathpix and Deepseek OCR implementations,
 * but are primarily designed for Deepseek's structured output format.
 */

// Document-level type classification
export type OcrDocumentType = 'equation' | 'chart' | 'mixed' | 'text';

// Block-level content type
export type OcrBlockKind = 'equation' | 'chart' | 'text';

// Bounding box for locating content in the image
export interface OcrBoundingBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

// Chart.js compatible data structure
export interface ChartJsDataset {
  label?: string;
  // Allow either simple y-array or (x,y) pairs
  data: number[] | Array<{ x: number; y: number }>;
}

export interface ChartJsData {
  labels?: (string | number)[];
  datasets: ChartJsDataset[];
}

export interface ChartJsConfig {
  type: 'line' | 'bar' | 'scatter';
  data: ChartJsData;
}

// Individual block in the OCR result
export interface OcrBlock {
  id: string; // e.g., "block_1"
  kind: OcrBlockKind;
  bbox?: OcrBoundingBox | null;

  // For equations:
  latex?: string | null; // KaTeX-compatible string

  // For charts/graphs:
  chartjs?: ChartJsConfig | null;

  // General info:
  description?: string; // short natural-language explanation
  raw_text?: string;    // any raw OCR text extracted
}

// Full Deepseek OCR result
export interface DeepseekOcrResult {
  type: OcrDocumentType;
  blocks: OcrBlock[];
}
