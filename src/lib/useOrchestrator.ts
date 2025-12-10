'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { Editor, TLShapeId } from 'tldraw';
import {
  OrchestratorRequest,
  OrchestratorResponse,
  OrchestratorAction,
  SessionState,
  BoardState,
  BoardElement,
  UserEvent,
  isRunOcrAction,
  isPlanDrawingAction,
  isSpeakAction,
  isAskClarificationAction,
  isNoOpAction,
  isSolveProblemAction,
  isWriteLatexAction,
  isUpdateSessionAction,
} from '@/lib/ai/orchestratorTypes';
import { Block } from '@/lib/useBlockParser';
import { applyLayoutOperations } from '@/lib/notebook/applyAiOperations';
import { LayoutOperation, LayoutResponse } from '@/lib/ai/layoutTypes';
import { NotebookElement } from '@/lib/notebook/notebookElements';

// ============================================
// TYPES
// ============================================

export interface OrchestratorState {
  isProcessing: boolean;
  lastIntent: string | null;
  lastError: string | null;
  sessionState: SessionState;
  pendingClarification: {
    question: string;
    options?: string[];
  } | null;
}

export interface UseOrchestratorOptions {
  editor: Editor | null;
  blocks: Block[];
  onRunOcr: () => Promise<void>;
  onSpeak?: (text: string, language?: string) => void;
  enabled?: boolean;
}

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Convert blocks to BoardElements for the orchestrator
 */
function blocksToBoardElements(blocks: Block[]): BoardElement[] {
  return blocks.map((block, index) => {
    // Map block content type to board element content type
    // BlockContentType is 'math' | 'visual' | 'unknown'
    let contentType: 'math' | 'visual' | 'text' | undefined;
    if (block.contentType === 'math') contentType = 'math';
    else if (block.contentType === 'visual') contentType = 'visual';
    // 'unknown' maps to undefined

    return {
      id: block.id,
      displayId: `B${index + 1}`,
      type: inferBlockType(block),
      bbox: {
        x1: block.bbox.x1,
        y1: block.bbox.y1,
        x2: block.bbox.x2,
        y2: block.bbox.y2,
      },
      rawOcr: block.ocrText || block.visualDescription || undefined,
      contentType,
      semanticTags: inferSemanticTags(block),
    };
  });
}

/**
 * Infer the type of a block based on its content
 */
function inferBlockType(block: Block): BoardElement['type'] {
  if (block.contentType === 'visual') return 'diagram';
  if (block.contentType === 'math') return 'math_handwriting';
  if (block.ocrText) {
    // Check if it looks like an equation
    if (/[=+\-*/^]/.test(block.ocrText) || /\d+[xyz]/.test(block.ocrText)) {
      return 'math_handwriting';
    }
    return 'typed_text';
  }
  return 'other';
}

/**
 * Infer semantic tags for a block
 */
function inferSemanticTags(block: Block): BoardElement['semanticTags'] {
  const tags: BoardElement['semanticTags'] = [];
  const text = block.ocrText?.toLowerCase() || '';

  if (/^[xyz]\s*=\s*[\d.]+$/i.test(block.ocrText?.trim() || '')) {
    tags.push('answer');
  }
  if (/solve|find|calculate/.test(text)) {
    tags.push('problem_statement');
  }
  if (/step\s*\d/.test(text)) {
    tags.push('step');
  }
  if (block.contentType === 'math') {
    tags.push('equation');
  }
  if (block.contentType === 'visual') {
    tags.push('graph');
  }

  return tags.length > 0 ? tags : undefined;
}

/**
 * Convert blocks to NotebookElements for layout operations
 */
function blocksToNotebookElements(blocks: Block[]): NotebookElement[] {
  return blocks.map((block, index) => ({
    id: block.id,
    displayId: `B${index + 1}`,
    type: block.contentType === 'math' ? 'equation' : block.contentType === 'visual' ? 'graph' : 'other',
    text: block.ocrText || block.visualDescription || null,
    bounds: {
      x: block.bbox.x1,
      y: block.bbox.y1,
      w: block.bbox.x2 - block.bbox.x1,
      h: block.bbox.y2 - block.bbox.y1,
    },
    meta: {
      role: 'none' as const,
      side: 'center' as const,
    },
  }));
}

// ============================================
// DEFAULT SESSION STATE
// ============================================

const DEFAULT_SESSION_STATE: SessionState = {
  mode: 'idle',
  currentProblemId: null,
  stepsDone: [],
  nextExpectedStep: null,
  userPrefs: {
    detailLevel: 'normal',
    explanationStyle: 'step_by_step',
    ttsLanguage: 'en',
    ttsEnabled: false,
  },
  conversationHistory: [],
};

// ============================================
// MAIN HOOK
// ============================================

export function useOrchestrator({
  editor,
  blocks,
  onRunOcr,
  onSpeak,
  enabled = true,
}: UseOrchestratorOptions) {
  const [state, setState] = useState<OrchestratorState>({
    isProcessing: false,
    lastIntent: null,
    lastError: null,
    sessionState: DEFAULT_SESSION_STATE,
    pendingClarification: null,
  });

  const blocksRef = useRef(blocks);
  const processingRef = useRef(false);

  // Keep blocks ref updated
  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

  /**
   * Send an event to the orchestrator and execute the returned actions
   */
  const processEvent = useCallback(async (event: UserEvent): Promise<void> => {
    if (!enabled || !editor || processingRef.current) {
      console.log('[Orchestrator] Skipping event - not ready or already processing');
      return;
    }

    processingRef.current = true;
    setState((prev) => ({
      ...prev,
      isProcessing: true,
      lastError: null,
      pendingClarification: null,
    }));

    try {
      const currentBlocks = blocksRef.current;

      // Build board state
      const boardState: BoardState = {
        elements: blocksToBoardElements(currentBlocks),
        currentPage: 1,
        totalPages: 100,
      };

      // Build request
      const request: OrchestratorRequest = {
        event,
        boardState,
        sessionState: state.sessionState,
      };

      console.log('[Orchestrator] Sending request:', {
        event: event.source,
        text: event.text,
        elements: boardState.elements.length,
      });

      // Call the orchestrator API
      const response = await fetch('/api/orchestrator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });

      const result: OrchestratorResponse = await response.json();

      if (!result.success || !result.plan) {
        throw new Error(result.error || 'Unknown orchestrator error');
      }

      console.log('[Orchestrator] Received plan:', result.plan.intent);
      console.log('[Orchestrator] Actions:', result.plan.actions.length);

      // Update state with intent
      setState((prev) => ({
        ...prev,
        lastIntent: result.plan!.intent,
      }));

      // Execute actions sequentially
      for (const action of result.plan.actions) {
        await executeAction(action, currentBlocks);
      }
    } catch (error) {
      console.error('[Orchestrator] Error:', error);
      setState((prev) => ({
        ...prev,
        lastError: error instanceof Error ? error.message : 'Unknown error',
      }));
    } finally {
      processingRef.current = false;
      setState((prev) => ({
        ...prev,
        isProcessing: false,
      }));
    }
  }, [enabled, editor, state.sessionState]);

  /**
   * Execute a single orchestrator action
   */
  const executeAction = useCallback(async (
    action: OrchestratorAction,
    currentBlocks: Block[]
  ): Promise<void> => {
    console.log('[Orchestrator] Executing action:', action.action);

    if (isRunOcrAction(action)) {
      // Run OCR
      console.log('[Orchestrator] Running OCR...');
      await onRunOcr();
    }

    if (isPlanDrawingAction(action)) {
      // Call the AI layout API to get specific operations
      console.log('[Orchestrator] Planning drawing:', action.args.instruction);
      const elements = blocksToNotebookElements(currentBlocks);

      const layoutResponse = await fetch('/api/ai-layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: action.args.instruction,
          elements,
        }),
      });

      const layoutResult: LayoutResponse = await layoutResponse.json();

      if (layoutResult.operations && layoutResult.operations.length > 0 && editor) {
        console.log('[Orchestrator] Applying layout operations:', layoutResult.operations.length);
        applyLayoutOperations(editor, elements, layoutResult.operations);
      }
    }

    if (isSpeakAction(action)) {
      // Speak text
      if (onSpeak) {
        console.log('[Orchestrator] Speaking:', action.args.text);
        onSpeak(action.args.text, action.args.language);
      }
    }

    if (isAskClarificationAction(action)) {
      // Set pending clarification
      console.log('[Orchestrator] Asking clarification:', action.args.question);
      setState((prev) => ({
        ...prev,
        pendingClarification: {
          question: action.args.question,
          options: action.args.options,
        },
      }));

      // Also speak the question if TTS is available
      if (onSpeak) {
        onSpeak(action.args.question);
      }
    }

    if (isSolveProblemAction(action)) {
      // TODO: Implement problem solving
      // For now, just log it
      console.log('[Orchestrator] Solve problem:', action.args.problemText);
      // This would call a math solver API and write the solution to the board
    }

    if (isWriteLatexAction(action)) {
      // TODO: Implement LaTeX writing
      console.log('[Orchestrator] Write LaTeX:', action.args.latex);
      // This would create a LaTeX shape on the board
    }

    if (isUpdateSessionAction(action)) {
      // Update session state
      console.log('[Orchestrator] Updating session:', action.args);
      setState((prev) => {
        const newSession = { ...prev.sessionState };
        if (action.args.mode) newSession.mode = action.args.mode;
        if (action.args.currentProblemId !== undefined) {
          newSession.currentProblemId = action.args.currentProblemId;
        }
        if (action.args.addStep) {
          newSession.stepsDone = [...newSession.stepsDone, action.args.addStep];
        }
        if (action.args.nextExpectedStep !== undefined) {
          newSession.nextExpectedStep = action.args.nextExpectedStep;
        }
        return { ...prev, sessionState: newSession };
      });
    }

    if (isNoOpAction(action)) {
      // No-op, just log
      console.log('[Orchestrator] NoOp:', action.args.reason);
      if (action.args.response && onSpeak) {
        onSpeak(action.args.response);
      }
    }
  }, [editor, onRunOcr, onSpeak]);

  /**
   * Send a voice transcript to the orchestrator
   */
  const processVoiceInput = useCallback((transcript: string, language?: string) => {
    const event: UserEvent = {
      source: 'voice',
      text: transcript,
      language: language || 'en',
      timestamp: Date.now(),
    };
    processEvent(event);
  }, [processEvent]);

  /**
   * Notify the orchestrator about new drawing activity
   */
  const notifyDrawingChange = useCallback(() => {
    // Debounced - only notify after user stops drawing
    const event: UserEvent = {
      source: 'pen',
      timestamp: Date.now(),
    };
    processEvent(event);
  }, [processEvent]);

  /**
   * Answer a pending clarification question
   */
  const answerClarification = useCallback((answer: string) => {
    if (!state.pendingClarification) return;

    // Clear the pending clarification
    setState((prev) => ({
      ...prev,
      pendingClarification: null,
    }));

    // Send the answer as a new voice event
    processVoiceInput(answer);
  }, [state.pendingClarification, processVoiceInput]);

  /**
   * Reset session state
   */
  const resetSession = useCallback(() => {
    setState((prev) => ({
      ...prev,
      sessionState: DEFAULT_SESSION_STATE,
      lastIntent: null,
      lastError: null,
      pendingClarification: null,
    }));
  }, []);

  return {
    // State
    isProcessing: state.isProcessing,
    lastIntent: state.lastIntent,
    lastError: state.lastError,
    sessionState: state.sessionState,
    pendingClarification: state.pendingClarification,

    // Actions
    processVoiceInput,
    notifyDrawingChange,
    answerClarification,
    resetSession,
    processEvent,
  };
}
