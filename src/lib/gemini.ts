/**
 * Gemini Vision module for describing graphs and charts.
 * Uses gemini-2.5-flash-lite for fast, cheap responses.
 */

import { GoogleGenAI } from '@google/genai';

// Prompt for describing visual content (graphs, charts, diagrams)
const VISUAL_DESCRIPTION_PROMPT = `Analyze this hand-drawn graph or diagram.

IMPORTANT: If this is a graph of a mathematical function (line, parabola, sine wave, exponential, etc.), you MUST provide the equation.

Your response MUST include:
1. Type of visual (line graph, parabola, sine curve, exponential, bar chart, etc.)
2. Key elements (axes labels, data points, curves, intercepts)
3. **EQUATION (REQUIRED for function graphs)**: Provide the equation in LaTeX format wrapped in $...$
   - For a line: $y = mx + b$ with actual values
   - For a parabola: $y = ax^2 + bx + c$ with actual values
   - For sine/cosine: $y = A\\sin(Bx + C) + D$ with actual values
   - For exponential: $y = a \\cdot b^x$ or $y = e^{kx}$ with actual values

Example output for a parabola:
"This is a parabola opening upward. The vertex appears to be at (0, -2) and it passes through points (-2, 2) and (2, 2). Equation: $y = x^2 - 2$"

Be concise but ALWAYS include the equation for any function graph.`;

// Prompt for OCR - extracting math/text/chemistry from handwritten content
const OCR_PROMPT = `You are an expert OCR system specialized in recognizing handwritten mathematical expressions, chemistry formulas, and text.

Analyze this image and extract ALL mathematical expressions, chemistry formulas, equations, and text content.

IMPORTANT RULES:
1. Output ONLY the LaTeX representation of the content - no explanations or commentary
2. For mathematical expressions, use proper LaTeX notation
3. For fractions, use \\frac{numerator}{denominator}
4. For square roots, use \\sqrt{...}
5. For exponents, use ^{...}
6. For subscripts, use _{...}
7. For Greek letters, use their LaTeX commands (\\alpha, \\beta, etc.)
8. For multiple lines/equations, separate them with \\\\ (double backslash)
9. If you see plain text mixed with math, wrap math in $ or \\(...\\)
10. If nothing recognizable, output an empty string

CHEMISTRY-SPECIFIC RULES:
11. For chemical formulas like H2O, use subscripts: H_2O
12. For reaction arrows, use \\rightarrow or \\longrightarrow
13. For polymer notation like (-CH2-)n, use proper subscripts and parentheses
14. For reversible reactions, use \\rightleftharpoons
15. Recognize common chemistry patterns: CxHy, nCxHy → (-CxHy-)n, etc.

Output ONLY the LaTeX - nothing else.`;

export type GeminiVisionResult = {
  description?: string;
  error?: string;
};

/**
 * Describe a visual (graph/chart/diagram) using Gemini Vision.
 * Uses gemini-2.5-flash-lite - fast and cost-effective.
 */
export async function describeVisualWithGemini(
  imageDataUrl: string
): Promise<GeminiVisionResult> {
  try {
    if (!process.env.GOOGLE_API_KEY) {
      console.error('[Gemini] GOOGLE_API_KEY not configured');
      return { error: 'GOOGLE_API_KEY not configured' };
    }

    console.log('[Gemini] Starting visual description with gemini-2.5-flash-lite...');

    // Extract base64 data and mime type from data URL
    const matches = imageDataUrl.match(/^data:(.+);base64,(.+)$/);
    if (!matches) {
      return { error: 'Invalid image data URL format' };
    }

    const mimeType = matches[1];
    const base64Data = matches[2];

    console.log('[Gemini] Image mime type:', mimeType, 'Base64 length:', base64Data.length);

    // Initialize the Gen AI Client
    const client = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

    // Use gemini-2.5-flash-lite - fast and cheap
    const response = await client.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            { text: VISUAL_DESCRIPTION_PROMPT },
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType,
              },
            },
          ],
        },
      ],
      config: {
        temperature: 0.1,
        maxOutputTokens: 1024,
      },
    });

    console.log('[Gemini] Response received');

    // Get text from response
    let description: string | undefined;

    if (response.text && typeof response.text === 'string') {
      description = response.text;
    } else if (response.candidates && response.candidates.length > 0) {
      const candidate = response.candidates[0];
      if (candidate.content?.parts && candidate.content.parts.length > 0) {
        const textPart = candidate.content.parts.find((p: { text?: string }) => p.text);
        if (textPart && 'text' in textPart) {
          description = textPart.text as string;
        }
      }
    }

    if (!description || description.trim().length === 0) {
      console.log('[Gemini] Empty response');
      return { error: 'Gemini returned empty description' };
    }

    console.log('[Gemini] Description:', description);
    return { description: description.trim() };
  } catch (error) {
    console.error('[Gemini] Error:', error);
    return {
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// Result type for Gemini OCR
export type GeminiOcrResult = {
  latex?: string;
  error?: string;
};

/**
 * Perform OCR using Gemini 2.5 Flash Lite.
 * Extracts mathematical expressions and text as LaTeX.
 * Used as fallback when Mathpix has low confidence.
 */
export async function performOcrWithGemini(
  imageDataUrl: string
): Promise<GeminiOcrResult> {
  try {
    if (!process.env.GOOGLE_API_KEY) {
      console.error('[Gemini OCR] GOOGLE_API_KEY not configured');
      return { error: 'GOOGLE_API_KEY not configured' };
    }

    console.log('[Gemini OCR] Starting OCR with gemini-2.5-flash-lite...');

    // Extract base64 data and mime type from data URL
    const matches = imageDataUrl.match(/^data:(.+);base64,(.+)$/);
    if (!matches) {
      return { error: 'Invalid image data URL format' };
    }

    const mimeType = matches[1];
    const base64Data = matches[2];

    console.log('[Gemini OCR] Image mime type:', mimeType, 'Base64 length:', base64Data.length);

    // Initialize the Gen AI Client
    const client = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

    // Use gemini-2.5-flash-lite for OCR
    const response = await client.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            { text: OCR_PROMPT },
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType,
              },
            },
          ],
        },
      ],
      config: {
        temperature: 0.1, // Low temperature for consistent OCR
        maxOutputTokens: 2048,
      },
    });

    console.log('[Gemini OCR] Response received');

    // Get text from response
    let latex: string | undefined;

    if (response.text && typeof response.text === 'string') {
      latex = response.text;
    } else if (response.candidates && response.candidates.length > 0) {
      const candidate = response.candidates[0];
      if (candidate.content?.parts && candidate.content.parts.length > 0) {
        const textPart = candidate.content.parts.find((p: { text?: string }) => p.text);
        if (textPart && 'text' in textPart) {
          latex = textPart.text as string;
        }
      }
    }

    // Clean up the response - remove markdown code blocks if present
    if (latex) {
      latex = latex.trim();
      // Remove ```latex ... ``` or ``` ... ``` wrappers
      if (latex.startsWith('```')) {
        latex = latex.replace(/^```(?:latex)?\n?/, '').replace(/\n?```$/, '');
      }
      latex = latex.trim();
    }

    if (!latex || latex.length === 0) {
      console.log('[Gemini OCR] Empty response - no content recognized');
      return { latex: undefined };
    }

    console.log('[Gemini OCR] Extracted LaTeX:', latex);
    return { latex };
  } catch (error) {
    console.error('[Gemini OCR] Error:', error);
    return {
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
