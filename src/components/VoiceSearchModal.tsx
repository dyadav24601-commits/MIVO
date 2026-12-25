import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceLang = "en-IN" | "hi-IN";

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
};

type SpeechRecognitionErrorEventLike = {
  error: string;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isVoiceSearchSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function MicIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
    </svg>
  );
}

const LANG_KEY = "mivo_voice_lang";

type Props = {
  onResult: (transcript: string) => void;
  onUnsupported: (message: string) => void;
  onClose: () => void;
};

export default function VoiceSearchModal({
  onResult,
  onUnsupported,
  onClose
}: Props) {
  const [lang, setLang] = useState<VoiceLang>(() => {
    try {
      return localStorage.getItem(LANG_KEY) === "hi-IN" ? "hi-IN" : "en-IN";
    } catch {
      return "en-IN";
    }
  });
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const completedRef = useRef(false);

  const stopRecognition = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {}
    }
  }, []);

  const startRecognition = useCallback(
    (targetLang: VoiceLang) => {
      stopRecognition();
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        onUnsupported(
          "Voice search is not supported in this browser. Please try Chrome or Edge."
        );
        onClose();
        return;
      }

      completedRef.current = false;
      setErrorMsg("");
      setTranscript("");

      const rec = new Ctor();
      rec.lang = targetLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setListening(true);
      };

      rec.onresult = event => {
        let interimText = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) {
            finalText += piece;
          } else {
            interimText += piece;
          }
        }
        const combined = (finalText || interimText).trim();
        if (combined) setTranscript(combined);

        const cleanedFinal = finalText.trim();
        if (cleanedFinal && !completedRef.current) {
          completedRef.current = true;
          stopRecognition();
          onResult(cleanedFinal);
          onClose();
        }
      };

      rec.onerror = event => {
        if (completedRef.current) return;
        setListening(false);
        const code = event.error;
        if (code === "not-allowed" || code === "service-not-allowed") {
          setErrorMsg(
            "Microphone permission denied. Please allow mic access in your browser settings."
          );
        } else if (code === "no-speech") {
          setErrorMsg(
            targetLang === "hi-IN"
              ? "कोई आवाज़ नहीं सुनाई दी। दोबारा बोलने के लिए Mic दबाएँ।"
              : "Didn't catch that. Tap the mic to try again."
          );
        } else if (code === "network") {
          setErrorMsg("Network error while listening. Please check your connection.");
        } else if (code !== "aborted") {
          setErrorMsg("Could not start voice search. Please try again.");
        }
      };

      rec.onend = () => {
        setListening(false);
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        setListening(false);
        setErrorMsg("Could not access microphone. Tap the mic to try again.");
      }
    },
    [onClose, onResult, onUnsupported, stopRecognition]
  );

  useEffect(() => {
    startRecognition(lang);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopRecognition();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      stopRecognition();
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [lang, onClose, startRecognition, stopRecognition]);

  const switchLang = (next: VoiceLang) => {
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {}
    setLang(next);
  };

  return (
    <div
      role="dialog"
      aria-label="Voice Search"
      onClick={() => {
        stopRecognition();
        onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 110,
        background: "rgba(15, 10, 30, 0.45)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20
      }}
    >
      <style>{`
        @keyframes mivoVoicePulse {
          0% { transform: scale(1); opacity: 0.65; }
          70% { transform: scale(1.75); opacity: 0; }
          100% { transform: scale(1.75); opacity: 0; }
        }
      `}</style>

      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 380,
          background: "#FFFFFF",
          border: "1px solid rgba(124, 58, 237, 0.25)",
          borderRadius: 22,
          padding: "22px 20px 24px",
          textAlign: "center",
          color: "#0F0F0F",
          boxShadow: "0 18px 48px rgba(0, 0, 0, 0.65)",
          position: "relative"
        }}
      >
        {/* Close button */}
        <button
          type="button"
          aria-label="Close voice search"
          onClick={() => {
            stopRecognition();
            onClose();
          }}
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            width: 34,
            height: 34,
            borderRadius: "50%",
            background: "#F3E8FF",
            border: "1px solid #DDD6FE",
            color: "#374151",
            fontSize: 16,
            cursor: "pointer",
            display: "grid",
            placeItems: "center"
          }}
        >
          ✕
        </button>

        {/* Language toggle: English (IN) / Hindi */}
        <div
          style={{
            display: "inline-flex",
            gap: 4,
            padding: 4,
            borderRadius: 999,
            background: "#F5F3FF",
            border: "1px solid #EDE9FE",
            marginBottom: 22
          }}
        >
          <button
            type="button"
            onClick={() => switchLang("en-IN")}
            style={{
              padding: "6px 12px",
              borderRadius: 999,
              border: 0,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              background: lang === "en-IN" ? "#7C3AED" : "transparent",
              color: lang === "en-IN" ? "#fff" : "#6B7280"
            }}
          >
            English (IN)
          </button>
          <button
            type="button"
            onClick={() => switchLang("hi-IN")}
            style={{
              padding: "6px 12px",
              borderRadius: 999,
              border: 0,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              background: lang === "hi-IN" ? "#7C3AED" : "transparent",
              color: lang === "hi-IN" ? "#fff" : "#6B7280"
            }}
          >
            हिंदी
          </button>
        </div>

        {/* Status heading */}
        <div style={{ fontSize: 20, fontWeight: 800, color: "#fff", marginBottom: 8 }}>
          {errorMsg
            ? lang === "hi-IN"
              ? "दोबारा कोशिश करें"
              : "Try again"
            : lang === "hi-IN"
              ? "सुन रहा हूँ..."
              : "Listening..."}
        </div>

        {/* Live transcript preview */}
        <p
          style={{
            minHeight: 44,
            margin: "0 0 26px",
            fontSize: 15,
            lineHeight: 1.45,
            color: transcript ? "#4C1D95" : errorMsg ? "#B91C1C" : "#6B7280",
            fontWeight: transcript ? 600 : 400
          }}
        >
          {transcript ||
            errorMsg ||
            (lang === "hi-IN"
              ? "हिंदी या English में बोलें..."
              : "Speak in English or Hindi...")}
        </p>

        {/* Animated pulsing purple microphone button */}
        <div
          style={{
            position: "relative",
            width: 84,
            height: 84,
            margin: "0 auto 10px",
            display: "grid",
            placeItems: "center"
          }}
        >
          {listening && (
            <>
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  borderRadius: "50%",
                  background: "rgba(124, 58, 237, 0.25)",
                  animation: "mivoVoicePulse 1.6s ease-out infinite"
                }}
              />
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  borderRadius: "50%",
                  background: "rgba(124, 58, 237, 0.18)",
                  animation: "mivoVoicePulse 1.6s ease-out 0.6s infinite"
                }}
              />
            </>
          )}
          <button
            type="button"
            aria-label={listening ? "Stop and retry" : "Start listening"}
            onClick={() => startRecognition(lang)}
            style={{
              position: "relative",
              zIndex: 2,
              width: 72,
              height: 72,
              borderRadius: "50%",
              border: 0,
              background: listening
                ? "linear-gradient(135deg, #7C3AED 0%, #6366F1 100%)"
                : "#EDE9FE",
              color: listening ? "#fff" : "#6D28D9",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              boxShadow: listening
                ? "0 0 28px rgba(124, 58, 237, 0.65)"
                : "none"
            }}
          >
            <MicIcon size={30} />
          </button>
        </div>

        <div style={{ fontSize: 11.5, color: "#6B7280", marginTop: 8 }}>
          {listening ? "Tap mic to restart" : "Tap mic to speak"}
        </div>
      </div>
    </div>
  );
}
