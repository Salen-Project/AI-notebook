'use client';

import React, { useEffect, useRef, useState } from 'react';
import katex from 'katex';

interface LatexLabelProps {
  latex: string;
  displayMode?: boolean;
}

/**
 * Renders a LaTeX string using KaTeX.
 * Falls back to showing raw LaTeX if rendering fails.
 */
export const LatexLabel: React.FC<LatexLabelProps> = ({
  latex,
  displayMode = false,
}) => {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!spanRef.current || !latex) return;

    try {
      // Clean up the LaTeX string - Mathpix sometimes returns arrays or extra formatting
      let cleanLatex = latex;

      // Check if this is multi-line content (contains \\ for line breaks)
      const hasMultipleLines = cleanLatex.includes('\\\\');

      // Remove \begin{array}...\end{array} wrapper if present and extract content
      const arrayMatch = cleanLatex.match(/\\begin\{array\}\s*\{[^}]*\}\s*([\s\S]*?)\\end\{array\}/);
      if (arrayMatch) {
        cleanLatex = arrayMatch[1].trim();
      }

      // Remove other environment wrappers but keep content
      cleanLatex = cleanLatex.replace(/\\begin\{[^}]+\}/g, '');
      cleanLatex = cleanLatex.replace(/\\end\{[^}]+\}/g, '');
      cleanLatex = cleanLatex.trim();

      // For multi-line content, wrap in aligned environment
      if (hasMultipleLines || cleanLatex.includes('\\\\')) {
        // Split by \\ and join with proper aligned formatting
        const lines = cleanLatex.split(/\s*\\\\\s*/).filter(l => l.trim());
        if (lines.length > 1) {
          // Wrap in gathered environment for multi-line display
          cleanLatex = `\\begin{gathered} ${lines.join(' \\\\ ')} \\end{gathered}`;
        } else if (lines.length === 1) {
          cleanLatex = lines[0];
        }
      }

      katex.render(cleanLatex, spanRef.current, {
        throwOnError: false,
        displayMode: false, // Use inline mode for compact rendering
        strict: false,
        trust: true,
        macros: {
          '\\f': '#1f(#2)',
        },
      });
      setError(null);
    } catch (err) {
      // Fallback: show raw LaTeX
      console.warn('[LatexLabel] KaTeX render error:', err);
      if (spanRef.current) {
        spanRef.current.textContent = latex;
      }
      setError(err instanceof Error ? err.message : 'Render error');
    }
  }, [latex, displayMode]);

  if (!latex) {
    return null;
  }

  return (
    <span
      ref={spanRef}
      className="katex-label"
      title={error ? `Error: ${error}\nRaw: ${latex}` : latex}
    />
  );
};

export default LatexLabel;
