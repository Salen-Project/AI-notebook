'use client';

import { useState, useCallback, useRef, KeyboardEvent } from 'react';
import { Editor, TLShapeId } from 'tldraw';
import { applyLayoutOperations, removeAiShapes, removeAllAiShapes } from '@/lib/notebook/applyAiOperations';
import { LayoutResponse } from '@/lib/ai/layoutTypes';
import { NotebookElement, NotebookElementType, NotebookElementRole } from '@/lib/notebook/notebookElements';
import { Block } from '@/lib/useBlockParser';

interface AiPromptBarProps {
  editor: Editor | null;
  blocks: Block[];
  onRunOcr?: () => Promise<void>;
}

type RequestStatus = 'idle' | 'loading' | 'ocr' | 'success' | 'error';

/**
 * Convert blocks (grouped strokes with OCR) to NotebookElements for the AI
 * Includes displayId (B1, B2, etc.) so users can reference specific blocks
 */
function blocksToNotebookElements(blocks: Block[]): NotebookElement[] {
  const elements: NotebookElement[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    // Determine element type based on content
    let type: NotebookElementType = 'other';
    if (block.contentType === 'math' && block.ocrText) {
      type = 'equation';
    } else if (block.contentType === 'visual') {
      type = 'graph';
    } else if (block.ocrText) {
      // Check if it looks like an equation
      if (/[=+\-*/^]/.test(block.ocrText) || /\d+[xyz]/.test(block.ocrText)) {
        type = 'equation';
      } else {
        type = 'text';
      }
    }

    // Determine role based on content
    let role: NotebookElementRole = 'none';
    if (block.ocrText) {
      const text = block.ocrText.toLowerCase();
      if (/^[xyz]\s*=\s*[\d.]+$/i.test(block.ocrText.trim())) {
        role = 'answer';
      } else if (/solve|find|calculate/.test(text)) {
        role = 'question';
      }
    }

    // Determine side based on position
    const centerX = (block.bbox.x1 + block.bbox.x2) / 2;
    const side: 'left' | 'right' | 'center' | 'unknown' =
      centerX < -200 ? 'left' : centerX > 200 ? 'right' : 'center';

    // Get the text content - use OCR text or visual description
    const text = block.ocrText || block.visualDescription || null;

    // Generate display ID (B1, B2, etc.) matching what's shown in the overlay
    const displayId = `B${i + 1}`;

    elements.push({
      id: block.id,
      displayId,
      type,
      text,
      bounds: {
        x: block.bbox.x1,
        y: block.bbox.y1,
        w: block.bbox.x2 - block.bbox.x1,
        h: block.bbox.y2 - block.bbox.y1,
      },
      meta: {
        role,
        side,
      },
    });
  }

  return elements;
}

export function AiPromptBar({ editor, blocks, onRunOcr }: AiPromptBarProps) {
  const [instruction, setInstruction] = useState('');
  const [status, setStatus] = useState<RequestStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastCreatedShapeIds, setLastCreatedShapeIds] = useState<TLShapeId[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = useCallback(async () => {
    if (!editor || !instruction.trim() || status === 'loading' || status === 'ocr') {
      return;
    }

    setErrorMessage(null);

    try {
      // Step 1: Check if any blocks need OCR (have state 'changed')
      const blocksNeedingOcr = blocks.filter(b => b.state === 'changed');
      
      if (blocksNeedingOcr.length > 0 && onRunOcr) {
        console.log('[AiPromptBar] Running OCR first for', blocksNeedingOcr.length, 'blocks...');
        setStatus('ocr');
        
        try {
          await onRunOcr();
          console.log('[AiPromptBar] OCR completed');
        } catch (ocrError) {
          console.warn('[AiPromptBar] OCR failed, continuing with existing data:', ocrError);
        }
      }

      setStatus('loading');

      // Step 2: Convert blocks to NotebookElements (now with fresh OCR data)
      // Re-read blocks after OCR (they may have been updated)
      const elements = blocksToNotebookElements(blocks);
      console.log('[AiPromptBar] Converted blocks to elements:', elements.length);
      console.log('[AiPromptBar] Elements with text:', elements.filter(e => e.text).map(e => ({ id: e.id, text: e.text?.substring(0, 30) })));

      if (elements.length === 0) {
        setStatus('error');
        setErrorMessage('No elements on the canvas. Draw something first!');
        return;
      }

      // Step 3: Call the AI layout API
      const response = await fetch('/api/ai-layout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          instruction: instruction.trim(),
          elements,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `API error: ${response.status}`);
      }

      const data: LayoutResponse = await response.json();
      console.log('[AiPromptBar] Received operations:', data.operations.length);

      if (data.operations.length === 0) {
        setStatus('error');
        setErrorMessage('Could not understand the instruction. Try being more specific.');
        return;
      }

      // Step 4: Apply the operations to the canvas (creates shapes including latex shapes)
      const createdIds = applyLayoutOperations(editor, elements, data.operations);
      setLastCreatedShapeIds(createdIds);

      setStatus('success');
      setInstruction('');

      // Reset status after a short delay
      setTimeout(() => {
        setStatus('idle');
      }, 2000);
    } catch (error) {
      console.error('[AiPromptBar] Error:', error);
      setStatus('error');
      setErrorMessage(error instanceof Error ? error.message : 'Unknown error occurred');
    }
  }, [editor, instruction, status, blocks, onRunOcr]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  const handleUndoLast = useCallback(() => {
    if (!editor || lastCreatedShapeIds.length === 0) return;
    removeAiShapes(editor, lastCreatedShapeIds);
    setLastCreatedShapeIds([]);
  }, [editor, lastCreatedShapeIds]);

  const handleClearAll = useCallback(() => {
    if (!editor) return;
    removeAllAiShapes(editor);
    setLastCreatedShapeIds([]);
  }, [editor]);

  // Get status text
  const getStatusText = () => {
    switch (status) {
      case 'success':
        return (
          <span style={{ color: '#22c55e', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M20 6L9 17l-5-5" />
            </svg>
            Annotations added!
          </span>
        );
      case 'error':
        return (
          <span style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M15 9l-6 6M9 9l6 6" />
            </svg>
            {errorMessage || 'Something went wrong'}
          </span>
        );
      case 'ocr':
        return <span style={{ opacity: 0.7 }}>Running OCR to recognize content...</span>;
      case 'loading':
        return <span style={{ opacity: 0.7 }}>Processing your instruction...</span>;
      default:
        return (
          <span style={{ opacity: 0.7 }}>
            Describe what to draw (e.g., "underline the equation")
          </span>
        );
    }
  };

  // Get button text
  const getButtonContent = () => {
    if (status === 'ocr') {
      return (
        <>
          <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
            <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          OCR...
        </>
      );
    }
    if (status === 'loading') {
      return (
        <>
          <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
            <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          Drawing...
        </>
      );
    }
    return (
      <>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </svg>
        Draw
      </>
    );
  };

  return (
    <div
      className="absolute top-2 left-1/2 transform -translate-x-1/2 z-50"
      style={{
        width: 'min(480px, calc(100vw - 160px))',
      }}
    >
      <div
        style={{
          background: 'rgba(255, 255, 255, 0.95)',
          backdropFilter: 'blur(10px)',
          borderRadius: '10px',
          boxShadow: '0 2px 12px rgba(0, 0, 0, 0.12)',
          padding: '8px 12px',
          border: '1px solid rgba(0, 0, 0, 0.08)',
        }}
      >
        {/* Input row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {/* AI icon */}
          <div
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '6px',
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
              <path d="M12 2L2 7l10 5 10-5-10-5z" />
              <path d="M2 17l10 5 10-5" />
              <path d="M2 12l10 5 10-5" />
            </svg>
          </div>

          {/* Input field */}
          <input
            ref={inputRef}
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Circle the answer and draw an arrow to the graph..."
            disabled={status === 'loading' || status === 'ocr' || !editor}
            style={{
              flex: 1,
              padding: '6px 10px',
              border: '1px solid #e0e0e0',
              borderRadius: '6px',
              fontSize: '13px',
              color: '#1f2937', // Dark text color
              outline: 'none',
              transition: 'border-color 0.2s, box-shadow 0.2s',
              backgroundColor: (status === 'loading' || status === 'ocr') ? '#f5f5f5' : 'white',
            }}
            onFocus={(e) => {
              e.target.style.borderColor = '#6366f1';
              e.target.style.boxShadow = '0 0 0 2px rgba(99, 102, 241, 0.1)';
            }}
            onBlur={(e) => {
              e.target.style.borderColor = '#e0e0e0';
              e.target.style.boxShadow = 'none';
            }}
          />

          {/* Submit button */}
          <button
            onClick={handleSubmit}
            disabled={status === 'loading' || status === 'ocr' || !instruction.trim() || !editor}
            style={{
              padding: '6px 14px',
              borderRadius: '6px',
              border: 'none',
              background:
                (status === 'loading' || status === 'ocr')
                  ? '#9ca3af'
                  : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              color: 'white',
              fontSize: '13px',
              fontWeight: 500,
              cursor: (status === 'loading' || status === 'ocr') ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              transition: 'opacity 0.2s, transform 0.1s',
              opacity: !instruction.trim() || !editor ? 0.5 : 1,
            }}
            onMouseDown={(e) => {
              if (status !== 'loading' && status !== 'ocr') {
                (e.target as HTMLButtonElement).style.transform = 'scale(0.98)';
              }
            }}
            onMouseUp={(e) => {
              (e.target as HTMLButtonElement).style.transform = 'scale(1)';
            }}
          >
            {getButtonContent()}
          </button>
        </div>

        {/* Status/action row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: '6px',
            paddingTop: '6px',
            borderTop: '1px solid rgba(0, 0, 0, 0.05)',
          }}
        >
          {/* Status message */}
          <div style={{ fontSize: '11px', color: '#666' }}>
            {getStatusText()}
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: '6px' }}>
            {lastCreatedShapeIds.length > 0 && (
              <button
                onClick={handleUndoLast}
                style={{
                  padding: '3px 8px',
                  borderRadius: '5px',
                  border: '1px solid #e0e0e0',
                  background: 'white',
                  color: '#666',
                  fontSize: '11px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 7v6h6" />
                  <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
                </svg>
                Undo
              </button>
            )}
            <button
              onClick={handleClearAll}
              style={{
                padding: '3px 8px',
                borderRadius: '5px',
                border: '1px solid #e0e0e0',
                background: 'white',
                color: '#666',
                fontSize: '11px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '3px',
              }}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              </svg>
              Clear AI
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
