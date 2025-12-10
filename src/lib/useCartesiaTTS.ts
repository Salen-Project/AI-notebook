'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

interface UseCartesiaTTSOptions {
  voiceId?: string;
  modelId?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
}

interface UseCartesiaTTSReturn {
  isSpeaking: boolean;
  isLoading: boolean;
  speak: (text: string) => Promise<void>;
  stop: () => void;
  error: string | null;
}

// Default voice - Cartesia's default English voice
const DEFAULT_VOICE_ID = '694f9389-aac1-45b6-b726-9d9369183238';
const DEFAULT_MODEL_ID = 'sonic-2';

export function useCartesiaTTS(options: UseCartesiaTTSOptions = {}): UseCartesiaTTSReturn {
  const {
    voiceId = DEFAULT_VOICE_ID,
    modelId = DEFAULT_MODEL_ID,
    onStart,
    onEnd,
    onError,
  } = options;

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioQueueRef = useRef<Float32Array[]>([]);
  const isPlayingRef = useRef(false);
  const streamCompleteRef = useRef(false);

  // Cleanup function
  const cleanup = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
      } catch (e) {
        // Ignore if already stopped
      }
      sourceNodeRef.current = null;
    }

    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }

    audioQueueRef.current = [];
    isPlayingRef.current = false;
    streamCompleteRef.current = false;
    setIsSpeaking(false);
    setIsLoading(false);
  }, []);

  // Stop speaking
  const stop = useCallback(() => {
    cleanup();
    console.log('[TTS] Stopped');
    onEnd?.();
  }, [cleanup, onEnd]);

  // Play audio from queue
  const playNextChunk = useCallback(async () => {
    if (!audioContextRef.current || audioQueueRef.current.length === 0 || isPlayingRef.current) {
      // Check if stream is complete and queue is empty
      if (streamCompleteRef.current && audioQueueRef.current.length === 0 && !isPlayingRef.current) {
        setIsSpeaking(false);
        onEnd?.();
      }
      return;
    }

    isPlayingRef.current = true;
    const chunk = audioQueueRef.current.shift()!;

    try {
      const audioBuffer = audioContextRef.current.createBuffer(1, chunk.length, 44100);
      audioBuffer.getChannelData(0).set(chunk);

      const source = audioContextRef.current.createBufferSource();
      sourceNodeRef.current = source;
      source.buffer = audioBuffer;
      source.connect(audioContextRef.current.destination);

      source.onended = () => {
        isPlayingRef.current = false;
        if (audioQueueRef.current.length > 0) {
          playNextChunk();
        } else if (streamCompleteRef.current) {
          setIsSpeaking(false);
          onEnd?.();
        }
      };

      source.start();
    } catch (err) {
      console.error('[TTS] Playback error:', err);
      isPlayingRef.current = false;
    }
  }, [onEnd]);

  // Speak text using Cartesia TTS via WebSocket
  const speak = useCallback(async (text: string) => {
    if (!text.trim()) return;

    cleanup();
    setError(null);
    setIsLoading(true);
    streamCompleteRef.current = false;

    try {
      const apiKey = process.env.NEXT_PUBLIC_CARTESIA_API_KEY;
      if (!apiKey) {
        throw new Error('Cartesia API key not found. Add NEXT_PUBLIC_CARTESIA_API_KEY to .env');
      }

      // Initialize AudioContext
      if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
        audioContextRef.current = new AudioContext({ sampleRate: 44100 });
      }

      // Resume AudioContext if suspended (required for autoplay policies)
      if (audioContextRef.current.state === 'suspended') {
        await audioContextRef.current.resume();
      }

      // Create WebSocket connection using Cartesia's API
      const wsUrl = `wss://api.cartesia.ai/tts/websocket?api_key=${apiKey}&cartesia_version=2024-06-10`;
      console.log('[TTS] Connecting to Cartesia...');
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[TTS] WebSocket connected');
        setIsLoading(false);
        setIsSpeaking(true);
        onStart?.();

        // Send TTS request with correct format (snake_case for Cartesia API)
        const request = {
          model_id: modelId,
          transcript: text,
          voice: {
            mode: 'id',
            id: voiceId,
          },
          output_format: {
            container: 'raw',
            encoding: 'pcm_f32le',
            sample_rate: 44100,
          },
          language: 'en',
          context_id: `tts-${Date.now()}`,
        };

        console.log('[TTS] Sending request:', request);
        ws.send(JSON.stringify(request));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          if (data.error) {
            console.error('[TTS] Error from server:', data.error);
            setError(data.error);
            onError?.(data.error);
            cleanup();
            return;
          }

          // Handle audio chunk
          if (data.type === 'chunk' && data.data) {
            // Decode base64 audio data
            const binaryString = atob(data.data);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }

            // Convert to Float32Array (PCM F32LE)
            const floatData = new Float32Array(bytes.buffer);
            audioQueueRef.current.push(floatData);

            // Start playing if not already
            if (!isPlayingRef.current) {
              playNextChunk();
            }
          }

          // Handle stream completion
          if (data.type === 'done' || data.done) {
            console.log('[TTS] Stream complete');
            streamCompleteRef.current = true;
            ws.close();

            // If nothing is playing and queue is empty, we're done
            if (!isPlayingRef.current && audioQueueRef.current.length === 0) {
              setIsSpeaking(false);
              onEnd?.();
            }
          }
        } catch (err) {
          console.error('[TTS] Error parsing message:', err, event.data);
        }
      };

      ws.onerror = (event) => {
        console.error('[TTS] WebSocket error:', event);
        setError('WebSocket connection error');
        onError?.('WebSocket connection error');
        cleanup();
      };

      ws.onclose = (event) => {
        console.log('[TTS] WebSocket closed:', event.code, event.reason);
        wsRef.current = null;
      };

    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to start TTS';
      console.error('[TTS] Error:', errorMsg);
      setError(errorMsg);
      onError?.(errorMsg);
      setIsLoading(false);
    }
  }, [voiceId, modelId, onStart, onEnd, onError, cleanup, playNextChunk]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close();
      }
    };
  }, [cleanup]);

  return {
    isSpeaking,
    isLoading,
    speak,
    stop,
    error,
  };
}
