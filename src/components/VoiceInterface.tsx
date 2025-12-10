'use client';

import { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Volume2, Loader2 } from 'lucide-react';

interface VoiceInterfaceProps {
    onSpeechResult: (text: string) => void;
    isProcessing: boolean;
}

export default function VoiceInterface({ onSpeechResult, isProcessing }: VoiceInterfaceProps) {
    const [isListening, setIsListening] = useState(false);
    const [transcript, setTranscript] = useState('');
    const recognitionRef = useRef<any>(null);

    useEffect(() => {
        if (typeof window !== 'undefined' && 'webkitSpeechRecognition' in window) {
            // @ts-ignore
            const recognition = new window.webkitSpeechRecognition();
            recognition.continuous = false;
            recognition.interimResults = true;
            recognition.lang = 'en-US';

            recognition.onstart = () => {
                setIsListening(true);
            };

            recognition.onend = () => {
                setIsListening(false);
            };

            recognition.onresult = (event: any) => {
                let finalTranscript = '';
                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    if (event.results[i].isFinal) {
                        finalTranscript += event.results[i][0].transcript;
                    } else {
                        setTranscript(event.results[i][0].transcript);
                    }
                }

                if (finalTranscript) {
                    setTranscript(finalTranscript);
                    onSpeechResult(finalTranscript);
                }
            };

            recognitionRef.current = recognition;
        } else {
            console.warn('Speech recognition not supported in this browser.');
        }
    }, [onSpeechResult]);

    const toggleListening = () => {
        if (isListening) {
            recognitionRef.current?.stop();
        } else {
            setTranscript('');
            recognitionRef.current?.start();
        }
    };

    return (
        <div className="flex flex-col items-center gap-4">
            <div className="relative">
                <button
                    onClick={toggleListening}
                    disabled={isProcessing}
                    className={`p-4 rounded-full shadow-lg transition-all transform hover:scale-105 ${isListening
                            ? 'bg-red-500 text-white animate-pulse'
                            : isProcessing
                                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                >
                    {isProcessing ? (
                        <Loader2 className="w-8 h-8 animate-spin" />
                    ) : isListening ? (
                        <MicOff className="w-8 h-8" />
                    ) : (
                        <Mic className="w-8 h-8" />
                    )}
                </button>
                {isListening && (
                    <span className="absolute -top-2 -right-2 flex h-4 w-4">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-4 w-4 bg-red-500"></span>
                    </span>
                )}
            </div>

            {transcript && (
                <div className="bg-white/90 backdrop-blur p-3 rounded-lg shadow-sm border border-gray-200 max-w-xs text-center">
                    <p className="text-sm text-gray-700 italic">"{transcript}"</p>
                </div>
            )}
        </div>
    );
}

export function speak(text: string) {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(text);
        window.speechSynthesis.speak(utterance);
    }
}
