import { NextRequest, NextResponse } from 'next/server';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import {
  OrchestratorRequest,
  OrchestratorResponse,
  OrchestratorPlan,
} from '@/lib/ai/orchestratorTypes';
import {
  ORCHESTRATOR_SYSTEM_PROMPT,
  buildOrchestratorUserMessage,
} from '@/lib/ai/orchestratorPrompt';

// ============================================
// ZOD SCHEMAS FOR STRUCTURED OUTPUT
// ============================================

// Action argument schemas
const BBoxSchema = z.object({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
});

const PositionSchema = z.union([
  z.object({
    x: z.number(),
    y: z.number(),
  }),
  z.object({
    relativeTo: z.string(),
    placement: z.enum(['above', 'below', 'left', 'right']),
    offset: z.number().optional(),
  }),
]);

// Individual action schemas
const AnalyzeRegionActionSchema = z.object({
  action: z.literal('analyze_region'),
  args: z.object({
    regionId: z.string().optional(),
    bbox: BBoxSchema.optional(),
  }),
});

const SolveProblemActionSchema = z.object({
  action: z.literal('solve_problem'),
  args: z.object({
    problemText: z.string(),
    problemType: z.enum(['equation', 'system', 'word_problem', 'geometry', 'calculus']).optional(),
    language: z.string().optional(),
    showSteps: z.boolean().optional(),
  }),
});

const PlanDrawingActionSchema = z.object({
  action: z.literal('plan_drawing'),
  args: z.object({
    instruction: z.string(),
    placement: z.string().optional(),
    elements: z.array(z.string()).optional(),
  }),
});

const SpeakActionSchema = z.object({
  action: z.literal('speak'),
  args: z.object({
    text: z.string(),
    language: z.string().optional(),
  }),
});

const AskClarificationActionSchema = z.object({
  action: z.literal('ask_clarification'),
  args: z.object({
    question: z.string(),
    options: z.array(z.string()).optional(),
  }),
});

const RunOcrActionSchema = z.object({
  action: z.literal('run_ocr'),
  args: z.object({
    blockIds: z.array(z.string()).optional(),
  }),
});

const UpdateSessionActionSchema = z.object({
  action: z.literal('update_session'),
  args: z.object({
    mode: z.enum(['idle', 'solving', 'teaching', 'drawing', 'listening']).optional(),
    currentProblemId: z.string().nullable().optional(),
    addStep: z.string().optional(),
    nextExpectedStep: z.string().nullable().optional(),
  }),
});

const WriteLatexActionSchema = z.object({
  action: z.literal('write_latex'),
  args: z.object({
    latex: z.string(),
    position: PositionSchema,
  }),
});

const NoOpActionSchema = z.object({
  action: z.literal('noop'),
  args: z.object({
    reason: z.string(),
    response: z.string().optional(),
  }),
});

// Union of all actions
const OrchestratorActionSchema = z.discriminatedUnion('action', [
  AnalyzeRegionActionSchema,
  SolveProblemActionSchema,
  PlanDrawingActionSchema,
  SpeakActionSchema,
  AskClarificationActionSchema,
  RunOcrActionSchema,
  UpdateSessionActionSchema,
  WriteLatexActionSchema,
  NoOpActionSchema,
]);

// Main orchestrator plan schema
const OrchestratorPlanSchema = z.object({
  intent: z.string().describe('Brief description of what the user wants'),
  reasoning: z.string().describe('Why these actions were chosen'),
  actions: z.array(OrchestratorActionSchema).describe('List of actions to execute'),
});

// ============================================
// LANGCHAIN MODEL INITIALIZATION (Claude Haiku 4.5)
// ============================================

const model = new ChatAnthropic({
  modelName: 'claude-3-5-haiku-latest',
  temperature: 0.3,
  maxTokens: 2048,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
});

// Create structured output model
const structuredModel = model.withStructuredOutput(OrchestratorPlanSchema, {
  name: 'orchestrator_plan',
});

// ============================================
// API ROUTE HANDLER
// ============================================

export async function POST(req: NextRequest) {
  try {
    // Parse request body
    const body: OrchestratorRequest = await req.json();
    const { event, boardState, sessionState } = body;

    // Validate input
    if (!event || !event.source) {
      return NextResponse.json(
        { success: false, error: 'Missing or invalid event' },
        { status: 400 }
      );
    }

    if (!boardState) {
      return NextResponse.json(
        { success: false, error: 'Missing board state' },
        { status: 400 }
      );
    }

    if (!sessionState) {
      return NextResponse.json(
        { success: false, error: 'Missing session state' },
        { status: 400 }
      );
    }

    console.log(`[Orchestrator] Processing event: ${event.source}, text: "${event.text || '(none)'}"`);
    console.log(`[Orchestrator] Board elements: ${boardState.elements.length}`);
    console.log(`[Orchestrator] Session mode: ${sessionState.mode}`);

    // Build user message
    const userMessage = buildOrchestratorUserMessage(
      {
        source: event.source,
        text: event.text,
        language: event.language,
        selection: event.selection,
      },
      {
        elements: boardState.elements.map((el) => ({
          id: el.id,
          displayId: el.displayId,
          type: el.type,
          bbox: el.bbox,
          rawOcr: el.rawOcr,
          contentType: el.contentType,
        })),
      },
      {
        mode: sessionState.mode,
        currentProblemId: sessionState.currentProblemId,
        stepsDone: sessionState.stepsDone,
      }
    );

    console.log('[Orchestrator] User message:', userMessage);

    // Call LangChain with structured output
    const plan = await structuredModel.invoke([
      new SystemMessage(ORCHESTRATOR_SYSTEM_PROMPT),
      new HumanMessage(userMessage),
    ]);

    console.log(`[Orchestrator] Plan: ${plan.intent}`);
    console.log(`[Orchestrator] Actions: ${plan.actions.length}`);
    plan.actions.forEach((action, i) => {
      console.log(`[Orchestrator]   ${i + 1}. ${action.action}:`, JSON.stringify(action.args));
    });

    // Return the plan
    const response: OrchestratorResponse = {
      success: true,
      plan: plan as OrchestratorPlan,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error('[Orchestrator] Error:', error);

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
