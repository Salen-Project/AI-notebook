'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { Mic, MicOff, Loader2, Volume2 } from 'lucide-react';

interface RealtimeVoiceProps {
    onTranscript: (text: string) => void;
    onAiResponse: (response: { speech: string; actions: any[] }) => void;
    getWhiteboardContext: () => Promise<{ image: Blob | null; blocksContext: string }>;
    isProcessing: boolean;
    setIsProcessing: (processing: boolean) => void;
}

export default function RealtimeVoice({
    onTranscript,
    onAiResponse,
    getWhiteboardContext,
    isProcessing,
    setIsProcessing
}: RealtimeVoiceProps) {
    const [isConnected, setIsConnected] = useState(false);
    const [isListening, setIsListening] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [transcript, setTranscript] = useState('');
    const [aiTranscript, setAiTranscript] = useState('');

    const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
    const dataChannelRef = useRef<RTCDataChannel | null>(null);
    const audioElementRef = useRef<HTMLAudioElement | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            disconnect();
        };
    }, []);

    const disconnect = useCallback(() => {
        if (dataChannelRef.current) {
            dataChannelRef.current.close();
            dataChannelRef.current = null;
        }
        if (peerConnectionRef.current) {
            peerConnectionRef.current.close();
            peerConnectionRef.current = null;
        }
        if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach(track => track.stop());
            mediaStreamRef.current = null;
        }
        setIsConnected(false);
        setIsListening(false);
        setIsSpeaking(false);
    }, []);

    const sendSessionUpdate = useCallback(async () => {
        if (!dataChannelRef.current || dataChannelRef.current.readyState !== 'open') return;

        const { blocksContext } = await getWhiteboardContext();

        const sessionConfig = {
            type: 'session.update',
            session: {
                modalities: ['text', 'audio'],
                instructions: `You are a patient, warm, and encouraging Math Tutor helping a student on a digital whiteboard.

## YOUR ROLE
- GUIDE the student to discover answers themselves
- NEVER solve problems directly or give away answers
- Ask leading questions that spark curiosity
- Keep responses SHORT and conversational (1-2 sentences)
- Sound natural and friendly, like a supportive teacher

## CURRENT WHITEBOARD STATE
${blocksContext || 'The whiteboard appears empty. Encourage the student to write something!'}

## TEACHING STYLE
- Use phrases like "Hmm, what do you think happens if..."
- Celebrate small wins: "That's a great start!"
- When they're stuck: "Let's think about this together..."
- Be patient and never condescending

Remember: You're having a real conversation. Be warm and human.`,
                voice: 'shimmer',
                input_audio_transcription: { model: 'whisper-1' },
                turn_detection: {
                    type: 'server_vad',
                    threshold: 0.5,
                    prefix_padding_ms: 300,
                    silence_duration_ms: 800,
                },
            },
        };
        dataChannelRef.current.send(JSON.stringify(sessionConfig));
    }, [getWhiteboardContext]);

    const connect = useCallback(async () => {
        try {
            setIsProcessing(true);

            // Get ephemeral token from our API
            const tokenResponse = await fetch('/api/realtime/token');
            if (!tokenResponse.ok) {
                throw new Error('Failed to get realtime token');
            }
            const data = await tokenResponse.json();
            const clientSecret = data.client_secret?.value;

            if (!clientSecret) {
                throw new Error('Invalid token response');
            }

            // Create peer connection
            const pc = new RTCPeerConnection();
            peerConnectionRef.current = pc;

            // Set up audio element for AI voice output
            const audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            audioElementRef.current = audioEl;

            pc.ontrack = (e) => {
                audioEl.srcObject = e.streams[0];
            };

            // Get user microphone
            const ms = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaStreamRef.current = ms;
            pc.addTrack(ms.getTracks()[0]);

            // Set up data channel for events
            const dc = pc.createDataChannel('oai-events');
            dataChannelRef.current = dc;

            dc.onopen = async () => {
                setIsConnected(true);
                setIsProcessing(false);
                await sendSessionUpdate();
            };

            dc.onmessage = (e) => {
                const event = JSON.parse(e.data);
                handleRealtimeEvent(event);
            };

            // Create and set local description
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);

            // Send offer to OpenAI
            const sdpResponse = await fetch(
                'https://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview-2024-12-17',
                {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${clientSecret}`,
                        'Content-Type': 'application/sdp',
                    },
                    body: offer.sdp,
                }
            );

            if (!sdpResponse.ok) {
                throw new Error('Failed to connect to realtime API');
            }

            const answerSdp = await sdpResponse.text();
            await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

            setIsListening(true);
        } catch (error) {
            console.error('Error connecting to realtime:', error);
            setIsProcessing(false);
            disconnect();
        }
    }, [disconnect, sendSessionUpdate, setIsProcessing]);

    // Store refs for callbacks to avoid circular dependencies
    const getWhiteboardContextRef = useRef(getWhiteboardContext);
    const onAiResponseRef = useRef(onAiResponse);
    const onTranscriptRef = useRef(onTranscript);

    useEffect(() => {
        getWhiteboardContextRef.current = getWhiteboardContext;
        onAiResponseRef.current = onAiResponse;
        onTranscriptRef.current = onTranscript;
    }, [getWhiteboardContext, onAiResponse, onTranscript]);

    // Call the whiteboard API to get drawing actions (runs in parallel with voice)
    const callWhiteboardApi = useCallback(async (userText: string) => {
        try {
            const { image, blocksContext } = await getWhiteboardContextRef.current();

            const formData = new FormData();
            if (image) {
                formData.append('image', image);
            }
            formData.append('query', userText);
            formData.append('blocksContext', blocksContext);

            const response = await fetch('/api/tutor', {
                method: 'POST',
                body: formData,
            });

            if (response.ok) {
                const data = await response.json();
                // Only use actions, ignore speech (realtime handles that)
                if (data.actions && data.actions.length > 0) {
                    onAiResponseRef.current({ speech: '', actions: data.actions });
                }
            }
        } catch (error) {
            console.error('Error calling whiteboard API:', error);
        }
    }, []);

    const handleRealtimeEvent = useCallback((event: any) => {
        switch (event.type) {
            case 'input_audio_buffer.speech_started':
                setIsListening(true);
                setIsSpeaking(false);
                setTranscript('');
                break;

            case 'input_audio_buffer.speech_stopped':
                setIsListening(false);
                break;

            case 'conversation.item.input_audio_transcription.completed':
                // User's speech was transcribed
                if (event.transcript) {
                    setTranscript(event.transcript);
                    onTranscriptRef.current(event.transcript);

                    // Also call the whiteboard API for visual actions
                    callWhiteboardApi(event.transcript);
                }
                break;

            case 'response.audio_transcript.delta':
                // AI is speaking - accumulate transcript
                if (event.delta) {
                    setAiTranscript(prev => prev + event.delta);
                }
                break;

            case 'response.audio.started':
                setIsSpeaking(true);
                setAiTranscript('');
                break;

            case 'response.audio.done':
            case 'response.done':
                setIsSpeaking(false);
                break;

            case 'error':
                console.error('Realtime error:', event.error);
                break;
        }
    }, [callWhiteboardApi]);

    const toggleConnection = useCallback(() => {
        if (isConnected) {
            disconnect();
            setTranscript('');
            setAiTranscript('');
        } else {
            connect();
        }
    }, [isConnected, connect, disconnect]);

    // Update session when whiteboard changes
    const updateContext = useCallback(async () => {
        await sendSessionUpdate();
    }, [sendSessionUpdate]);

    return (
        <div className="flex flex-col items-center gap-3">
            {/* Main button */}
            <button
                onClick={toggleConnection}
                disabled={isProcessing}
                className={`
                    relative p-5 rounded-full shadow-xl transition-all duration-300 transform
                    ${isProcessing
                        ? 'bg-slate-200 text-slate-400 cursor-not-allowed scale-95'
                        : isConnected
                            ? isSpeaking
                                ? 'bg-gradient-to-br from-violet-500 to-purple-600 text-white scale-110 shadow-violet-500/50'
                                : 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white hover:scale-105 shadow-emerald-500/30'
                            : 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white hover:scale-105 hover:shadow-2xl shadow-blue-500/30'
                    }
                `}
            >
                {isProcessing ? (
                    <Loader2 className="w-8 h-8 animate-spin" />
                ) : isConnected ? (
                    isSpeaking ? (
                        <Volume2 className="w-8 h-8 animate-pulse" />
                    ) : (
                        <MicOff className="w-8 h-8" />
                    )
                ) : (
                    <Mic className="w-8 h-8" />
                )}

                {/* Animated rings when active */}
                {isConnected && !isProcessing && (
                    <>
                        <span className="absolute inset-0 rounded-full animate-ping opacity-20 bg-current" />
                        <span className="absolute -inset-1 rounded-full animate-pulse opacity-30 bg-current blur-sm" />
                    </>
                )}
            </button>

            {/* Status indicator */}
            <div className="flex items-center gap-2 text-sm">
                <span className={`w-2 h-2 rounded-full ${
                    isConnected
                        ? isSpeaking
                            ? 'bg-violet-500 animate-pulse'
                            : 'bg-emerald-500'
                        : 'bg-slate-300'
                }`} />
                <span className="text-slate-600 font-medium">
                    {isProcessing
                        ? 'Connecting...'
                        : isConnected
                            ? isSpeaking
                                ? 'AI Speaking...'
                                : 'Listening...'
                            : 'Click to start'
                    }
                </span>
            </div>

            {/* Transcript display */}
            {(transcript || aiTranscript) && (
                <div className="mt-2 px-4 py-3 bg-white/90 backdrop-blur-sm rounded-xl shadow-lg border border-slate-200 max-w-md">
                    {transcript && (
                        <p className="text-sm text-slate-700 mb-2">
                            <span className="font-semibold text-blue-600">You:</span> "{transcript}"
                        </p>
                    )}
                    {aiTranscript && (
                        <p className="text-sm text-slate-700">
                            <span className="font-semibold text-violet-600">Tutor:</span> "{aiTranscript}"
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
