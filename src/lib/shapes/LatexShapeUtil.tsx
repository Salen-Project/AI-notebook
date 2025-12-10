'use client';

import {
  Geometry2d,
  HTMLContainer,
  RecordProps,
  Rectangle2d,
  ShapeUtil,
  T,
  TLBaseShape,
  TLResizeInfo,
  resizeBox,
} from 'tldraw';
import { useEffect, useRef, useState } from 'react';
import katex from 'katex';

// ============================================
// LATEX SHAPE TYPE DEFINITION
// ============================================

/**
 * Custom shape type for rendering LaTeX/KaTeX content
 * Integrates natively with tldraw - can be erased, selected, moved
 */
export type LatexShape = TLBaseShape<
  'latex',
  {
    w: number;
    h: number;
    text: string;
    scale: number;
  }
>;

// ============================================
// LATEX RENDERER COMPONENT
// ============================================

function LatexRenderer({ text, onMeasure }: { text: string; onMeasure?: (w: number, h: number) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || !text) return;

    try {
      // Clean up LaTeX string
      let cleanLatex = text;

      // Handle multi-line content
      const hasMultipleLines = cleanLatex.includes('\\\\');

      // Remove array wrappers if present
      const arrayMatch = cleanLatex.match(/\\begin\{array\}\s*\{[^}]*\}\s*([\s\S]*?)\\end\{array\}/);
      if (arrayMatch) {
        cleanLatex = arrayMatch[1].trim();
      }

      // Remove other environment wrappers
      cleanLatex = cleanLatex.replace(/\\begin\{[^}]+\}/g, '');
      cleanLatex = cleanLatex.replace(/\\end\{[^}]+\}/g, '');
      cleanLatex = cleanLatex.trim();

      // Wrap multi-line in gathered environment
      if (hasMultipleLines || cleanLatex.includes('\\\\')) {
        const lines = cleanLatex.split(/\s*\\\\\s*/).filter(l => l.trim());
        if (lines.length > 1) {
          cleanLatex = `\\begin{gathered} ${lines.join(' \\\\ ')} \\end{gathered}`;
        } else if (lines.length === 1) {
          cleanLatex = lines[0];
        }
      }

      katex.render(cleanLatex, containerRef.current, {
        throwOnError: false,
        displayMode: true,
        strict: false,
        trust: true,
        macros: {
          '\\f': '#1f(#2)',
        },
      });

      setError(null);

      // Measure rendered size and report back
      if (onMeasure && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        // Add padding
        onMeasure(rect.width + 16, rect.height + 12);
      }
    } catch (err) {
      console.warn('[LatexShape] KaTeX render error:', err);
      if (containerRef.current) {
        containerRef.current.textContent = text;
      }
      setError(err instanceof Error ? err.message : 'Render error');
    }
  }, [text, onMeasure]);

  if (!text) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      style={{
        padding: '4px',
        fontFamily: 'KaTeX_Main, Times New Roman, serif',
        fontSize: '28px',
        color: '#1a1a2e',
        lineHeight: 1.3,
        background: 'transparent',
      }}
      title={error ? `Error: ${error}\nRaw: ${text}` : text}
    />
  );
}

// ============================================
// LATEX SHAPE UTIL CLASS
// ============================================

export class LatexShapeUtil extends ShapeUtil<LatexShape> {
  static override type = 'latex' as const;

  static override props: RecordProps<LatexShape> = {
    w: T.number,
    h: T.number,
    text: T.string,
    scale: T.number,
  };

  getDefaultProps(): LatexShape['props'] {
    return {
      w: 200,
      h: 56,
      text: 'x^2 + y^2 = r^2',
      scale: 1,
    };
  }

  // Shape behavior configuration
  override canEdit() {
    return false; // LaTeX shapes are not editable inline
  }

  override canResize() {
    return true;
  }

  override isAspectRatioLocked() {
    return true; // Keep aspect ratio when resizing
  }

  // Geometry for hit testing and bounds
  getGeometry(shape: LatexShape): Geometry2d {
    return new Rectangle2d({
      width: shape.props.w,
      height: shape.props.h,
      isFilled: true,
    });
  }

  // Handle resize
  override onResize(shape: LatexShape, info: TLResizeInfo<LatexShape>) {
    return resizeBox(shape, info);
  }

  // Main render component
  component(shape: LatexShape) {
    return (
      <HTMLContainer
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          pointerEvents: 'all',
          backgroundColor: 'transparent',
          overflow: 'visible',
        }}
      >
        <LatexRenderer text={shape.props.text} />
      </HTMLContainer>
    );
  }

  // Selection indicator (blue outline)
  indicator(shape: LatexShape) {
    return (
      <rect
        width={shape.props.w}
        height={shape.props.h}
        rx={4}
        ry={4}
      />
    );
  }

  /**
   * Render the shape to SVG for export.
   * This is critical for OCR to see the latex content!
   * We render the text as SVG text elements so OCR can read it.
   */
  override toSvg(shape: LatexShape) {
    const { w, h, text } = shape.props;

    // Clean up the LaTeX for display
    // Remove common LaTeX commands to make it more readable for OCR
    let displayText = text
      .replace(/\\\\/g, ' ')           // Line breaks to spaces
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)') // Fractions
      .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')  // Square roots
      .replace(/\\[a-z]+\{([^}]*)\}/g, '$1')   // Other commands
      .replace(/[{}]/g, '')            // Remove remaining braces
      .replace(/\s+/g, ' ')            // Normalize whitespace
      .trim();

    // If the text is still the original LaTeX (for simple expressions), use it
    if (displayText === '' || displayText.length < text.length / 3) {
      displayText = text;
    }

    // Return React SVG elements
    return (
      <g>
        <rect width={w} height={h} fill="transparent" />
        <text
          x={4}
          y={h / 2 + 8}
          fontFamily="Times New Roman, serif"
          fontSize={24}
          fill="#1a1a2e"
        >
          {displayText}
        </text>
      </g>
    );
  }
}

export default LatexShapeUtil;
