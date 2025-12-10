import { NextRequest, NextResponse } from 'next/server';

// Mathpix API types
type MathpixRegion = {
  top_left_x: number;
  top_left_y: number;
  width: number;
  height: number;
};

type MathpixRequestBody = {
  src: string;
  region?: MathpixRegion;
  ocr?: ('math' | 'text')[];
  skip_recrop?: boolean;
  confidence_threshold?: number;
  confidence_rate_threshold?: number;
  formats?: string[];
  include_line_data?: boolean;
};

type MathpixLineData = {
  type: string;
  cnt: number;
  included: boolean;
  subtype?: string;
  latex?: string;
  text?: string;
};

type MathpixResponse = {
  error?: string;
  error_info?: {
    id?: string;
    message?: string;
  };
  latex?: string;
  latex_styled?: string;
  text?: string;
  latex_confidence?: number;
  latex_confidence_rate?: number;
  detection_list?: string[];
  detection_map?: Record<string, number>;
  position?: {
    top_left_x: number;
    top_left_y: number;
    width: number;
    height: number;
  };
  line_data?: MathpixLineData[];
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { src, region } = body as { src: string; region?: MathpixRegion };

    if (!src) {
      console.error('[OCR API] Missing src parameter');
      return NextResponse.json({ error: 'Missing src parameter' }, { status: 400 });
    }

    // Get Mathpix credentials from environment
    const appId = process.env.MATHPIX_APP_ID;
    const appKey = process.env.MATHPIX_APP_KEY;

    console.log('[OCR API] Credentials check:', {
      hasAppId: !!appId,
      hasAppKey: !!appKey,
      appIdLength: appId?.length,
    });

    if (!appId || !appKey) {
      console.error('[OCR API] Mathpix credentials not configured');
      return NextResponse.json(
        { error: 'Mathpix credentials not configured. Please add MATHPIX_APP_ID and MATHPIX_APP_KEY to your .env.local file.' },
        { status: 500 }
      );
    }

    // Build request body for Mathpix
    // Note: Mathpix recognizes chemistry as part of 'math' - arrows, subscripts, etc.
    const mathpixBody: MathpixRequestBody = {
      src,
      ocr: ['math', 'text'],
      skip_recrop: false, // Let Mathpix find content within the cropped image
      confidence_rate_threshold: 0.1, // Lower threshold for more results
      formats: ['latex_styled', 'text'],
      include_line_data: true, // Enable multi-line recognition
    };

    // Add region if provided
    if (region) {
      mathpixBody.region = region;
      console.log('[OCR API] Processing region:', region);
    }

    console.log('[OCR API] Calling Mathpix API...');

    // Call Mathpix API
    const response = await fetch('https://api.mathpix.com/v3/latex', {
      method: 'POST',
      headers: {
        'app_id': appId,
        'app_key': appKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(mathpixBody),
    });

    const responseText = await response.text();
    console.log('[OCR API] Mathpix response status:', response.status);
    console.log('[OCR API] Mathpix response:', responseText.substring(0, 500));

    if (!response.ok) {
      console.error('[OCR API] Mathpix error:', response.status, responseText);
      return NextResponse.json(
        { error: `Mathpix API error: ${response.status} - ${responseText}` },
        { status: response.status }
      );
    }

    let mathpixResponse: MathpixResponse;
    try {
      mathpixResponse = JSON.parse(responseText);
    } catch {
      console.error('[OCR API] Failed to parse Mathpix response');
      return NextResponse.json(
        { error: 'Failed to parse Mathpix response' },
        { status: 500 }
      );
    }

    // Check for Mathpix-level error
    if (mathpixResponse.error) {
      const errorMsg = mathpixResponse.error.toLowerCase();

      // Handle "soft" errors - these are valid responses meaning no recognizable content
      const softErrors = [
        'content not found',
        'geometry problems or diagrams not supported',
        'no math detected',
        'unable to process',
        'image too small',
      ];

      const isSoftError = softErrors.some(se => errorMsg.includes(se));

      if (isSoftError) {
        console.log('[OCR API] Soft error (no recognizable content):', mathpixResponse.error);
        // Return success with empty result and info message
        return NextResponse.json({
          latex: null,
          confidence: 0,
          info: mathpixResponse.error, // Informational message, not an error
        });
      }

      // Real errors
      console.error('[OCR API] Mathpix returned error:', mathpixResponse.error);
      return NextResponse.json({ error: mathpixResponse.error }, { status: 400 });
    }

    // Try to extract LaTeX from various possible fields
    let latex = mathpixResponse.latex_styled
      || mathpixResponse.latex
      || mathpixResponse.text
      || '';

    // If we have line_data, combine all lines (for multi-line content)
    if (mathpixResponse.line_data && mathpixResponse.line_data.length > 0) {
      const lines = mathpixResponse.line_data
        .filter(line => line.included && line.latex)
        .map(line => line.latex);

      if (lines.length > 0) {
        // Join lines with LaTeX newline command
        const combinedLatex = lines.join(' \\\\ ');
        // Only use combined if it has more content
        if (combinedLatex.length > latex.length) {
          latex = combinedLatex;
        }
      }
      console.log('[OCR API] Line data found:', mathpixResponse.line_data.length, 'lines');
    }

    const confidence = mathpixResponse.latex_confidence
      ?? mathpixResponse.latex_confidence_rate
      ?? 0;

    console.log('[OCR API] Extracted result:', { latex, confidence, hasLineData: !!mathpixResponse.line_data });

    // Return the relevant fields
    return NextResponse.json({
      latex: latex || null,
      confidence: confidence,
      raw: mathpixResponse, // Include raw response for debugging
    });
  } catch (error) {
    console.error('[OCR API] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
