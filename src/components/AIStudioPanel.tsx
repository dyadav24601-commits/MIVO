import React, { useState } from "react";
import { fmtStamp, type AIPack } from "../lib/aiAssist";
import { supabase } from "../lib/supabase";

export type AIAction =
  | "hindi_captions"
  | "summary"
  | "qa"
  | "chapters"
  | "title_desc"
  | "comment_summary"
  | "shorts_ideas";

type Props = {
  title: string;
  description: string | null;
  category: string | null;
  durationSec: number;
  comments: string[];
  aiPack: AIPack | null;
  onJumpTo: (time: number) => void;
  onSavePack: () => void;
  onClose: () => void;
};

const ACTIONS: { id: AIAction; label: string }[] = [
  { id: "hindi_captions", label: "हिंदी Captions" },
  { id: "summary", label: "Summary" },
  { id: "qa", label: "सवाल पूछें" },
  { id: "chapters", label: "Chapters" },
  { id: "title_desc", label: "Title / Desc" },
  { id: "comment_summary", label: "Comment Summary" },
  { id: "shorts_ideas", label: "Shorts सुझाव" }
];

export default function AIStudioPanel({
  title,
  description,
  category,
  durationSec,
  comments,
  aiPack,
  onJumpTo,
  onSavePack,
  onClose
}: Props) {
  const [active, setActive] = useState<AIAction>("summary");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [setupRequired, setSetupRequired] = useState(false);
  const [remainingToday, setRemainingToday] = useState<number | null>(null);

  const runAction = async (action: AIAction) => {
    setActive(action);
    setError("");
    setSetupRequired(false);

    if (action === "qa" && !question.trim()) {
      setResult("");
      return;
    }

    if (!supabase) {
      setError("Supabase कनेक्शन उपलब्ध नहीं है।");
      return;
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token || "";
    if (!token) {
      setResult("");
      setError("AI Studio इस्तेमाल करने के लिए पहले Login करें।");
      return;
    }

    setBusy(true);
    setResult("");

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          action,
          title,
          description: description || "",
          category: category || "",
          durationSec: Number.isFinite(durationSec) ? Math.round(durationSec) : 0,
          comments,
          question: question.trim()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (typeof data?.remainingToday === "number") {
        setRemainingToday(data.remainingToday);
      }
      if (!res.ok) {
        if (data?.setupRequired) setSetupRequired(true);
        setError(data?.error || `AI error (${res.status})`);
      } else {
        setResult(data?.text || "No response generated.");
      }
    } catch {
      setError("AI endpoint से कनेक्ट नहीं हो पाया। Vercel deployment या नेटवर्क जाँचें।");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="aikeys" style={{ margin: "0 0 14px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          marginBottom: 10
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 15 }}>✨ MIVO AI Studio</strong>
          <span
            style={{
              fontSize: 11,
              color: remainingToday === 0 ? "#fca5a5" : "#c4b5fd",
              background: "#26203b",
              border: "1px solid #4c3a80",
              borderRadius: 999,
              padding: "2px 8px"
            }}
          >
            {remainingToday !== null ? `${remainingToday}/5 left today` : "5/day limit"}
          </span>
        </div>
        <button
          type="button"
          style={{ background: "none", border: 0, color: "#fff", fontSize: 18 }}
          onClick={onClose}
          aria-label="Close AI Studio"
        >
          ✕
        </button>
      </div>

      <div className="ai-tabs">
        {ACTIONS.map(act => (
          <button
            key={act.id}
            type="button"
            className={`ai-tab${active === act.id ? " on" : ""}`}
            onClick={() => runAction(act.id)}
          >
            {act.label}
          </button>
        ))}
      </div>

      {active === "qa" && (
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input
            type="text"
            value={question}
            onChange={e => setQuestion(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") runAction("qa");
            }}
            placeholder="इस वीडियो से जुड़ा सवाल लिखें..."
            style={{
              flex: 1,
              minWidth: 0,
              background: "#13131f",
              border: "1px solid #4c3a80",
              borderRadius: 10,
              color: "#fff",
              padding: "9px 12px",
              fontSize: 13.5
            }}
          />
          <button
            type="button"
            disabled={busy || !question.trim()}
            onClick={() => runAction("qa")}
            style={{
              background: "#8b5cf6",
              color: "#fff",
              border: 0,
              borderRadius: 10,
              padding: "0 14px",
              fontWeight: 700,
              opacity: busy || !question.trim() ? 0.6 : 1
            }}
          >
            पूछें
          </button>
        </div>
      )}

      {busy && (
        <p style={{ color: "#c4b5fd", fontSize: 13, marginTop: 12 }}>
          AI जवाब तैयार कर रहा है...
        </p>
      )}

      {error && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 10,
            background: setupRequired ? "#23193b" : "#3a1d1d",
            border: `1px solid ${setupRequired ? "#7c3aed" : "#ef4444"}`,
            color: setupRequired ? "#e9d5ff" : "#fecaca",
            fontSize: 13,
            lineHeight: 1.5
          }}
        >
          <div>{error}</div>
          {setupRequired && (
            <div style={{ marginTop: 6, color: "#c4b5fd", fontSize: 12 }}>
              सुरक्षा के लिए API key सिर्फ server (`/api/ai`) पर रहती है, browser code में नहीं।
            </div>
          )}
        </div>
      )}

      {result && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 10,
            background: "#141221",
            border: "1px solid #3c3163",
            color: "#f4f4f5",
            fontSize: 13.5,
            lineHeight: 1.6,
            whiteSpace: "pre-wrap"
          }}
        >
          {result}
        </div>
      )}

      {aiPack && aiPack.chapters.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12, color: "#c4b5fd", marginBottom: 6 }}>
            Quick Chapters (Local) — टैप करके सीधे उसी समय पर जाएँ
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {aiPack.chapters.map(c => (
              <button
                key={c.time}
                type="button"
                className="keychip"
                onClick={() => onJumpTo(c.time)}
              >
                <span className="stamp">{fmtStamp(c.time)}</span>
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onSavePack}
            style={{
              marginTop: 10,
              background: "#30303d",
              color: "#fff",
              border: 0,
              borderRadius: 8,
              padding: "7px 12px",
              fontSize: 12.5,
              fontWeight: 600
            }}
          >
            Chapters सेव करें
          </button>
        </div>
      )}
    </div>
  );
}
