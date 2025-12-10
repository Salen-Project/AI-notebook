'use client';

import { useState, useRef, useCallback, useEffect } from 'react';

interface UseAssemblySTTOptions {
  onTranscript?: (text: string, isFinal: boolean) => void;
  onError?: (error: string) => void;
  sampleRate?: number;
}

interface UseAssemblySTTReturn {
  isListening: boolean;
  transcript: string;
  interimTranscript: string;
  startListening: () => Promise<void>;
  stopListening: () => void;
  error: string | null;
  isSupported: boolean;
}

export function useAssemblySTT(options: UseAssemblySTTOptions = {}): UseAssemblySTTReturn {
  const { onTranscript, onError, sampleRate = 16000 } = options;

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(true);

  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);

  // Check browser support on mount
  useEffect(() => {
    const checkSupport = () => {
      if (typeof window === 'undefined') {
        setIsSupported(false);
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsSupported(false);
        setError('Microphone not supported. Please use HTTPS or localhost.');
        return;
      }

      setIsSupported(true);
    };

    checkSupport();
  }, []);

  // Cleanup function
  const cleanup = useCallback(() => {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }

    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }

    if (socketRef.current) {
      if (socketRef.current.readyState === WebSocket.OPEN) {
        // v3 API: send end_of_stream message
        socketRef.current.send(JSON.stringify({ type: 'EndOfStream' }));
      }
      socketRef.current.close();
      socketRef.current = null;
    }

    setIsListening(false);
  }, []);

  // Stop listening
  const stopListening = useCallback(() => {
    cleanup();
    console.log('[STT] Stopped listening');
  }, [cleanup]);

  // Process audio and send to WebSocket
  const startAudioProcessing = useCallback((stream: MediaStream, socket: WebSocket) => {
    try {
      const audioContext = new AudioContext({ sampleRate });
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (socket.readyState !== WebSocket.OPEN) return;

        const inputData = e.inputBuffer.getChannelData(0);

        // Convert Float32Array to Int16Array (PCM16 little-endian)
        const pcmData = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          const sample = Math.max(-1, Math.min(1, inputData[i]));
          pcmData[i] = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
        }

        // v3 API: Send raw binary PCM audio data
        socket.send(pcmData.buffer);
      };

      source.connect(processor);
      processor.connect(audioContext.destination);

    } catch (err) {
      console.error('[STT] Audio processing error:', err);
    }
  }, [sampleRate]);

  // Start listening
  const startListening = useCallback(async () => {
    if (isListening) return;

    // Check browser support
    if (typeof window === 'undefined') {
      const msg = 'Cannot use microphone on server side';
      setError(msg);
      onError?.(msg);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'Microphone not supported. Please use HTTPS or localhost.';
      setError(msg);
      onError?.(msg);
      return;
    }

    setError(null);
    setTranscript('');
    setInterimTranscript('');

    try {
      // Get microphone access
      console.log('[STT] Requesting microphone access...');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: sampleRate,
          echoCancellation: true,
          noiseSuppression: true,
        }
      });
      streamRef.current = stream;
      console.log('[STT] Microphone access granted');

      // Get temporary token from our API route
      console.log('[STT] Getting AssemblyAI session token...');
      const tokenResponse = await fetch('/api/assembly-token', { method: 'POST' });
      if (!tokenResponse.ok) {
        const errorData = await tokenResponse.json();
        throw new Error(errorData.error || 'Failed to get AssemblyAI token');
      }
      const { token } = await tokenResponse.json();
      console.log('[STT] Got session token');

      // Create WebSocket connection to AssemblyAI v3 streaming API
      const wsUrl = `wss://streaming.assemblyai.com/v3/ws?sample_rate=${sampleRate}&token=${token}`;
      console.log('[STT] Connecting to AssemblyAI v3...');
      const socket = new WebSocket(wsUrl);
      socketRef.current = socket;

      socket.onopen = () => {
        console.log('[STT] WebSocket connected');
        setIsListening(true);
        // Start audio processing immediately after connection
        startAudioProcessing(stream, socket);
      };

      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        console.log('[STT] Received message:', data.type, data);

        if (data.error) {
          console.error('[STT] Error:', data.error);
          setError(data.error);
          onError?.(data.error);
          cleanup();
          return;
        }

        // v3 API uses 'Begin' message type
        if (data.type === 'Begin') {
          console.log('[STT] Session started:', data.id);
        }

        // v3 API uses 'Turn' message type
        // - end_of_turn: true means this is the final transcript for this turn
        // - turn_is_formatted: true means punctuation/capitalization is applied
        if (data.type === 'Turn') {
          const text = data.transcript || '';
          console.log('[STT] Turn:', { text, end_of_turn: data.end_of_turn, turn_is_formatted: data.turn_is_formatted });
          
          if (data.end_of_turn && text.trim()) {
            // Final transcript for this turn
            console.log('[STT] Final transcript:', text);
            setTranscript(prev => (prev ? prev + ' ' : '') + text);
            setInterimTranscript('');
            onTranscript?.(text, true);
          } else if (text) {
            // Partial/interim transcript
            setInterimTranscript(text);
            onTranscript?.(text, false);
          }
        }
      };

      socket.onerror = (event) => {
        console.error('[STT] WebSocket error:', event);
        setError('WebSocket connection error');
        onError?.('WebSocket connection error');
        cleanup();
      };

      socket.onclose = (event) => {
        console.log('[STT] WebSocket closed:', event.code, event.reason);
        cleanup();
      };

    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to start listening';
      console.error('[STT] Error:', errorMsg);
      setError(errorMsg);
      onError?.(errorMsg);
      cleanup();
    }
  }, [isListening, sampleRate, onTranscript, onError, cleanup, startAudioProcessing]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    isListening,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    error,
    isSupported,
  };
}
