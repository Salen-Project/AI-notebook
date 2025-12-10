'use client';

import { useState, useCallback, useEffect } from 'react';
import { useAssemblySTT } from '@/lib/useAssemblySTT';
import { useCartesiaTTS } from '@/lib/useCartesiaTTS';

interface VoiceControlProps {
  onTranscript?: (text: string) => void;
  textToSpeak?: string;
  onSpeakComplete?: () => void;
}

export function VoiceControl({ onTranscript, textToSpeak, onSpeakComplete }: VoiceControlProps) {
  const [lastSpokenText, setLastSpokenText] = useState<string>('');
  const [ttsInput, setTtsInput] = useState<string>('');
  const [showTtsInput, setShowTtsInput] = useState(false);

  // STT (Speech-to-Text) using AssemblyAI
  const {
    isListening,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    error: sttError,
    isSupported: isSttSupported,
  } = useAssemblySTT({
    onTranscript: (text, isFinal) => {
      if (isFinal && text.trim()) {
        onTranscript?.(text);
      }
    },
    onError: (error) => {
      console.error('[VoiceControl] STT Error:', error);
    },
  });

  // TTS (Text-to-Speech) using Cartesia
  const {
    isSpeaking,
    isLoading: isTtsLoading,
    speak,
    stop: stopSpeaking,
    error: ttsError,
  } = useCartesiaTTS({
    onStart: () => {
      console.log('[VoiceControl] TTS started');
    },
    onEnd: () => {
      console.log('[VoiceControl] TTS ended');
      onSpeakComplete?.();
    },
    onError: (error) => {
      console.error('[VoiceControl] TTS Error:', error);
    },
  });

  // Handle STT toggle
  const handleSttToggle = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // Handle TTS toggle - stop if speaking, or show input
  const handleTtsClick = useCallback(() => {
    if (isSpeaking) {
      stopSpeaking();
    } else {
      setShowTtsInput(!showTtsInput);
    }
  }, [isSpeaking, stopSpeaking, showTtsInput]);

  // Handle TTS submit
  const handleTtsSubmit = useCallback(() => {
    if (ttsInput.trim()) {
      speak(ttsInput.trim());
      setTtsInput('');
      setShowTtsInput(false);
    }
  }, [ttsInput, speak]);

  // Speak text when textToSpeak prop changes
  useEffect(() => {
    if (textToSpeak && textToSpeak !== lastSpokenText && !isSpeaking && !isTtsLoading) {
      setLastSpokenText(textToSpeak);
      speak(textToSpeak);
    }
  }, [textToSpeak, lastSpokenText, isSpeaking, isTtsLoading, speak]);

  // Display text for the transcript area
  const displayText = interimTranscript || transcript || '';

  return (
    <div className="flex items-center gap-2">
      {/* STT Button - Microphone */}
      <button
        onClick={handleSttToggle}
        disabled={!isSttSupported}
        className={`relative flex items-center justify-center w-10 h-10 rounded-full transition-all duration-200 ${
          !isSttSupported
            ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
            : isListening
            ? 'bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/30'
            : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
        }`}
        title={
          !isSttSupported
            ? 'Microphone not supported (requires HTTPS)'
            : isListening
            ? 'Click to stop listening'
            : 'Click to start listening (STT)'
        }
      >
        {/* Microphone Icon */}
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" x2="12" y1="19" y2="22" />
        </svg>

        {/* Pulsing animation when listening */}
        {isListening && (
          <span className="absolute inset-0 rounded-full animate-ping bg-red-400 opacity-30" />
        )}
      </button>

      {/* TTS Button - Speaker */}
      <button
        onClick={handleTtsClick}
        className={`relative flex items-center justify-center w-10 h-10 rounded-full transition-all duration-200 ${
          isSpeaking
            ? 'bg-blue-500 hover:bg-blue-600 text-white shadow-lg shadow-blue-500/30'
            : isTtsLoading
            ? 'bg-blue-300 text-white cursor-wait'
            : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
        }`}
        title={
          isSpeaking
            ? 'Click to stop speaking'
            : isTtsLoading
            ? 'Loading...'
            : 'Click to type text to speak (TTS)'
        }
      >
        {/* Speaker Icon */}
        {isSpeaking ? (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        ) : (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
        )}

        {/* Pulsing animation when speaking */}
        {isSpeaking && (
          <span className="absolute inset-0 rounded-full animate-pulse bg-blue-400 opacity-20" />
        )}

        {/* Loading spinner */}
        {isTtsLoading && (
          <span className="absolute inset-0 flex items-center justify-center">
            <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" />
              <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </span>
        )}
      </button>

      {/* TTS Input Box */}
      {showTtsInput && !isSpeaking && (
        <div className="flex items-center bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
          <input
            type="text"
            value={ttsInput}
            onChange={(e) => setTtsInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleTtsSubmit()}
            placeholder="Type to speak..."
            className="px-3 py-2 text-sm w-48 outline-none"
            autoFocus
          />
          <button
            onClick={handleTtsSubmit}
            disabled={!ttsInput.trim()}
            className="px-3 py-2 bg-blue-500 text-white text-sm hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed"
          >
            Speak
          </button>
        </div>
      )}

      {/* Transcript Display */}
      {displayText && (
        <div className="flex items-center bg-white/90 backdrop-blur-sm border border-gray-200 rounded-lg px-3 py-2 max-w-xs shadow-sm">
          <span className="text-sm text-gray-700 truncate">{displayText}</span>
        </div>
      )}

      {/* Error display */}
      {(sttError || ttsError) && (
        <div className="text-xs text-red-500 bg-red-50 px-2 py-1 rounded max-w-xs truncate">
          {sttError || ttsError}
        </div>
      )}
    </div>
  );
}
