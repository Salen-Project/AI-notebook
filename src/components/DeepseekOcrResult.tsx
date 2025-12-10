'use client';

import React from 'react';
import { DeepseekOcrResult as DeepseekResult, OcrBlock } from '@/lib/ocr-types';
import { LatexLabel } from './LatexLabel';
import { ChartBlock } from './ChartBlock';

interface DeepseekOcrResultProps {
  result: DeepseekResult;
  onClose?: () => void;
}

const BlockRenderer: React.FC<{ block: OcrBlock }> = ({ block }) => {
  return (
    <div
      style={{
        marginBottom: '16px',
        padding: '12px',
        background: 'rgba(255, 255, 255, 0.95)',
        borderRadius: '8px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
      }}
    >
      {/* Description label */}
      {block.description && (
        <div
          style={{
            fontSize: '12px',
            color: '#666',
            marginBottom: '8px',
            fontStyle: 'italic',
            borderLeft: '3px solid #3b82f6',
            paddingLeft: '8px',
          }}
        >
          {block.description}
        </div>
      )}

      {/* Content based on block kind */}
      {block.kind === 'equation' && block.latex && (
        <div
          style={{
            background: '#f8f9fa',
            padding: '12px',
            borderRadius: '4px',
            overflow: 'auto',
          }}
        >
          <LatexLabel latex={block.latex} displayMode={true} />
        </div>
      )}

      {block.kind === 'chart' && block.chartjs && (
        <div
          style={{
            background: '#fff',
            padding: '8px',
            borderRadius: '4px',
          }}
        >
          <ChartBlock config={block.chartjs} width={280} height={180} />
        </div>
      )}

      {block.kind === 'text' && block.raw_text && (
        <div
          style={{
            fontSize: '13px',
            color: '#333',
            lineHeight: 1.5,
          }}
        >
          {block.raw_text}
        </div>
      )}

      {/* Raw text debug info (collapsed) */}
      {block.raw_text && block.kind !== 'text' && (
        <details style={{ marginTop: '8px' }}>
          <summary
            style={{
              fontSize: '10px',
              color: '#999',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            Raw text
          </summary>
          <div
            style={{
              fontSize: '10px',
              color: '#666',
              fontFamily: 'monospace',
              marginTop: '4px',
              padding: '4px',
              background: '#f5f5f5',
              borderRadius: '2px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
            }}
          >
            {block.raw_text}
          </div>
        </details>
      )}
    </div>
  );
};

export const DeepseekOcrResultPanel: React.FC<DeepseekOcrResultProps> = ({
  result,
  onClose,
}) => {
  if (!result || !result.blocks || result.blocks.length === 0) {
    return null;
  }

  return (
    <div
      style={{
        position: 'fixed',
        top: '60px',
        right: '16px',
        width: '320px',
        maxHeight: 'calc(100vh - 80px)',
        background: 'rgba(248, 249, 250, 0.98)',
        borderRadius: '12px',
        boxShadow: '0 4px 24px rgba(0,0,0,0.15)',
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid #e5e7eb',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#fff',
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px', color: '#333' }}>
            Deepseek OCR Result
          </div>
          <div style={{ fontSize: '11px', color: '#666', marginTop: '2px' }}>
            Type: {result.type} | {result.blocks.length} block(s)
          </div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '4px',
              color: '#666',
              fontSize: '18px',
              lineHeight: 1,
            }}
            title="Close"
          >
            x
          </button>
        )}
      </div>

      {/* Blocks */}
      <div
        style={{
          padding: '12px',
          overflowY: 'auto',
          flex: 1,
        }}
      >
        {result.blocks.map((block, index) => (
          <BlockRenderer key={block.id || `block-${index}`} block={block} />
        ))}
      </div>
    </div>
  );
};

export default DeepseekOcrResultPanel;
