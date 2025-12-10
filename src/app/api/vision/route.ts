import { NextRequest, NextResponse } from 'next/server';
import { describeVisualWithGemini } from '@/lib/gemini';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { imageDataUrl } = body as { imageDataUrl?: string };

    if (!imageDataUrl) {
      console.error('[Vision API] Missing imageDataUrl parameter');
      return NextResponse.json({ error: 'Missing imageDataUrl parameter' }, { status: 400 });
    }

    // Check for API key
    if (!process.env.GOOGLE_API_KEY) {
      console.error('[Vision API] GOOGLE_API_KEY not configured');
      return NextResponse.json(
        { error: 'GOOGLE_API_KEY not configured. Please add it to your .env.local file.' },
        { status: 500 }
      );
    }

    console.log('[Vision API] Processing visual description request...');

    // Get description from Gemini
    const result = await describeVisualWithGemini(imageDataUrl);

    if (result.error) {
      console.error('[Vision API] Error:', result.error);
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    console.log('[Vision API] Description generated successfully');

    return NextResponse.json({ description: result.description });
  } catch (error) {
    console.error('[Vision API] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
