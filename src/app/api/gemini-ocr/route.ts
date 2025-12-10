import { NextRequest, NextResponse } from 'next/server';
import { performOcrWithGemini } from '@/lib/gemini';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { imageDataUrl } = body as { imageDataUrl?: string };

    if (!imageDataUrl) {
      console.error('[Gemini OCR API] Missing imageDataUrl parameter');
      return NextResponse.json({ error: 'Missing imageDataUrl parameter' }, { status: 400 });
    }

    // Check for API key
    if (!process.env.GOOGLE_API_KEY) {
      console.error('[Gemini OCR API] GOOGLE_API_KEY not configured');
      return NextResponse.json(
        { error: 'GOOGLE_API_KEY not configured. Please add it to your .env.local file.' },
        { status: 500 }
      );
    }

    console.log('[Gemini OCR API] Processing OCR request...');

    // Perform OCR using Gemini
    const result = await performOcrWithGemini(imageDataUrl);

    if (result.error) {
      console.error('[Gemini OCR API] Error:', result.error);
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    console.log('[Gemini OCR API] OCR completed successfully:', result.latex ? `${result.latex.length} chars` : 'no latex');

    return NextResponse.json({ latex: result.latex || null });
  } catch (error) {
    console.error('[Gemini OCR API] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
