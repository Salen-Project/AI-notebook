/**
 * AI Orchestrator Types
 *
 * The orchestrator is the "brain" of the AI whiteboard system.
 * It coordinates all modules: OCR, drawing, solving, TTS/STT, layout.
 */

import { NotebookElement } from '@/lib/notebook/notebookElements';
import { LayoutOperation } from './layoutTypes';

// ============================================
// USER EVENT TYPES
// ============================================

export type UserEventSource = 'voice' | 'pen' | 'gesture' | 'idle';

export interface UserEvent {
  source: UserEventSource;
  text?: string; // Transcript from voice, or inferred intent from gestures
  language?: string; // e.g., 'en', 'ru', 'uz'
  selection?: {
    regionId?: string; // Selected block ID
    bbox?: { x1: number; y1: number; x2: number; y2: number };
  };
  timestamp: number;
}

// ============================================
// BOARD STATE TYPES
// ============================================

export interface BoardElement {
  id: string;
  displayId: string; // B1, B2, etc.
  type: 'math_handwriting' | 'typed_text' | 'shape' | 'axis' | 'diagram' | 'latex' | 'other';
  bbox: { x1: number; y1: number; x2: number; y2: number };
  rawOcr?: string;
  semanticTags?: ('equation' | 'graph' | 'problem_statement' | 'answer' | 'step')[];
  contentType?: 'math' | 'visual' | 'text';
}

export interface BoardState {
  elements: BoardElement[];
  currentPage: number;
  totalPages: number;
}

// ============================================
// SESSION STATE TYPES
// ============================================

export type SessionMode = 'idle' | 'solving' | 'teaching' | 'drawing' | 'listening';

export interface SessionState {
  mode: SessionMode;
  currentProblemId: string | null;
  stepsDone: string[]; // Natural language descriptions of completed steps
  nextExpectedStep: string | null;
  userPrefs: {
    detailLevel: 'brief' | 'normal' | 'detailed';
    explanationStyle: 'formal' | 'casual' | 'step_by_step';
    ttsLanguage: string;
    ttsEnabled: boolean;
  };
  conversationHistory: ConversationTurn[];
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

// ============================================
// ORCHESTRATOR ACTION TYPES
// ============================================

// Analyze a region to extract clean math/text
export interface AnalyzeRegionAction {
  action: 'analyze_region';
  args: {
    regionId?: string;
    bbox?: { x1: number; y1: number; x2: number; y2: number };
  };
}

// Solve a problem and produce steps
export interface SolveProblemAction {
  action: 'solve_problem';
  args: {
    problemText: string;
    problemType?: 'equation' | 'system' | 'word_problem' | 'geometry' | 'calculus';
    language?: string;
    showSteps?: boolean;
  };
}

// Plan drawing operations (high-level)
export interface PlanDrawingAction {
  action: 'plan_drawing';
  args: {
    instruction: string;
    placement?: string; // e.g., "right_of:B1", "below:B2", "left_half"
    elements?: string[]; // Element IDs to include in the operation
  };
}

// Apply board operations (layout operations)
export interface ApplyBoardOpsAction {
  action: 'apply_board_ops';
  args: {
    operations: LayoutOperation[];
  };
}

// Speak text via TTS
export interface SpeakAction {
  action: 'speak';
  args: {
    text: string;
    language?: string;
  };
}

// Ask user for clarification
export interface AskClarificationAction {
  action: 'ask_clarification';
  args: {
    question: string;
    options?: string[]; // Suggested responses
  };
}

// Run OCR on blocks
export interface RunOcrAction {
  action: 'run_ocr';
  args: {
    blockIds?: string[]; // Specific blocks, or all changed if not specified
  };
}

// Update session state/mode
export interface UpdateSessionAction {
  action: 'update_session';
  args: {
    mode?: SessionMode;
    currentProblemId?: string | null;
    addStep?: string;
    nextExpectedStep?: string | null;
  };
}

// Write/render LaTeX on the board
export interface WriteLatexAction {
  action: 'write_latex';
  args: {
    latex: string;
    position: {
      x: number;
      y: number;
    } | {
      relativeTo: string; // Element ID
      placement: 'above' | 'below' | 'left' | 'right';
      offset?: number;
    };
  };
}

// No action needed (just acknowledge/respond)
export interface NoOpAction {
  action: 'noop';
  args: {
    reason: string; // Why no action is needed
    response?: string; // Optional response to show/speak
  };
}

// Union of all action types
export type OrchestratorAction =
  | AnalyzeRegionAction
  | SolveProblemAction
  | PlanDrawingAction
  | ApplyBoardOpsAction
  | SpeakAction
  | AskClarificationAction
  | RunOcrAction
  | UpdateSessionAction
  | WriteLatexAction
  | NoOpAction;

// ============================================
// ORCHESTRATOR RESPONSE
// ============================================

export interface OrchestratorPlan {
  intent: string; // What the orchestrator understood
  reasoning: string; // Brief explanation of the plan
  actions: OrchestratorAction[];
}

export interface OrchestratorRequest {
  event: UserEvent;
  boardState: BoardState;
  sessionState: SessionState;
}

export interface OrchestratorResponse {
  success: boolean;
  plan?: OrchestratorPlan;
  error?: string;
}

// ============================================
// TYPE GUARDS
// ============================================

export function isAnalyzeRegionAction(action: OrchestratorAction): action is AnalyzeRegionAction {
  return action.action === 'analyze_region';
}

export function isSolveProblemAction(action: OrchestratorAction): action is SolveProblemAction {
  return action.action === 'solve_problem';
}

export function isPlanDrawingAction(action: OrchestratorAction): action is PlanDrawingAction {
  return action.action === 'plan_drawing';
}

export function isApplyBoardOpsAction(action: OrchestratorAction): action is ApplyBoardOpsAction {
  return action.action === 'apply_board_ops';
}

export function isSpeakAction(action: OrchestratorAction): action is SpeakAction {
  return action.action === 'speak';
}

export function isAskClarificationAction(action: OrchestratorAction): action is AskClarificationAction {
  return action.action === 'ask_clarification';
}

export function isRunOcrAction(action: OrchestratorAction): action is RunOcrAction {
  return action.action === 'run_ocr';
}

export function isUpdateSessionAction(action: OrchestratorAction): action is UpdateSessionAction {
  return action.action === 'update_session';
}

export function isWriteLatexAction(action: OrchestratorAction): action is WriteLatexAction {
  return action.action === 'write_latex';
}

export function isNoOpAction(action: OrchestratorAction): action is NoOpAction {
  return action.action === 'noop';
}
