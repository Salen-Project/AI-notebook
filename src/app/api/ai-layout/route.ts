import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { LAYOUT_SYSTEM_PROMPT } from '@/lib/ai/layoutSystemPrompt';
import { LayoutResponse, LayoutRequest } from '@/lib/ai/layoutTypes';

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Model configuration
const MODEL_ID = 'claude-haiku-4-5-20251001'; // Claude Haiku 4.5 specific version

/**
 * Parse JSON from LLM response, handling potential markdown wrapping
 */
function parseJsonResponse(text: string): LayoutResponse {
  // Try to extract JSON from markdown code blocks if present
  const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonStr = jsonMatch ? jsonMatch[1].trim() : text.trim();

  try {
    const parsed = JSON.parse(jsonStr);
    // Validate structure
    if (!parsed.operations || !Array.isArray(parsed.operations)) {
      console.warn('[AI Layout] Invalid response structure, returning empty operations');
      return { operations: [] };
    }
    return parsed as LayoutResponse;
  } catch (error) {
    console.error('[AI Layout] Failed to parse JSON:', error);
    console.error('[AI Layout] Raw response:', text);
    return { operations: [] };
  }
}

export async function POST(req: NextRequest) {
  try {
    // Parse request body
    const body: LayoutRequest = await req.json();
    const { instruction, elements } = body;

    // Validate input
    if (!instruction || typeof instruction !== 'string') {
      return NextResponse.json(
        { error: 'Missing or invalid instruction' },
        { status: 400 }
      );
    }

    if (!elements || !Array.isArray(elements)) {
      return NextResponse.json(
        { error: 'Missing or invalid elements array' },
        { status: 400 }
      );
    }

    console.log(`[AI Layout] Processing instruction: "${instruction}"`);
    console.log(`[AI Layout] Elements count: ${elements.length}`);
    // Log element details for debugging
    elements.forEach((el, i) => {
      console.log(`[AI Layout] Element ${i}: id=${el.id}, type=${el.type}, text="${el.text || '(null)'}", bounds=(${Math.round(el.bounds?.x || 0)},${Math.round(el.bounds?.y || 0)})`);
    });

    // Build user message content as JSON
    const userContent = JSON.stringify({ instruction, elements }, null, 2);

    // Call Claude Haiku 4.5
    const message = await anthropic.messages.create({
      model: MODEL_ID,
      max_tokens: 1024,
      temperature: 0.2, // Low temperature for deterministic responses
      system: LAYOUT_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: userContent,
        },
      ],
    });

    // Extract text response
    const textContent = message.content.find((block) => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      console.error('[AI Layout] No text content in response');
      return NextResponse.json({ operations: [] });
    }

    const responseText = textContent.text;
    console.log('[AI Layout] Raw response:', responseText);

    // Parse the JSON response
    const layoutResponse = parseJsonResponse(responseText);
    console.log(`[AI Layout] Parsed ${layoutResponse.operations.length} operations`);

    // Return the operations
    return NextResponse.json(layoutResponse);
  } catch (error) {
    console.error('[AI Layout] Error:', error);

    // Handle specific Anthropic errors
    if (error instanceof Anthropic.APIError) {
      return NextResponse.json(
        {
          error: 'AI service error',
          details: error.message,
          operations: [],
        },
        { status: error.status || 500 }
      );
    }

    return NextResponse.json(
      {
        error: 'Internal server error',
        details: error instanceof Error ? error.message : 'Unknown error',
        operations: [],
      },
      { status: 500 }
    );
  }
}
