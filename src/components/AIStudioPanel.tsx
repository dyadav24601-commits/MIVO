import { useEffect, useMemo, useState } from "react";
import {
  answerFromRealMetadata,
  buildRealSummary,
  extractTimestampsFromText,
  fmtStamp,
  generateHashtags,
  summarizeRealComments,
  type AIPack,
  type Chapter,
  type KeyMomentSource
} from "../lib/aiAssist";
import { extractYouTubeVideoId } from "../lib/youtube";

export type AIAction =
  | "key_moments"
  | "summary"
  | "qa"
  | "comment_summary"
  | "tags";

type Props = {
  title: string;
  description: string | null;
  category: string | null;
  videoUrl: string;
  durationSec: number;
  comments: string[];
  aiPack: AIPack | null;
  onJumpTo: (time: number) => void;
  onSavePack: (pack: AIPack) => void;
  onClose: () => void;
};

type RemoteAnalysis = {
  id: string;
  available: boolean;
  title: string;
  author: string;
  duration: number;
  description: string;
  source: KeyMomentSource;
  chapters: Chapter[];
};

const ACTIONS: { id: AIAction; label: string }[] = [
  { id: "key_moments", label: "Key Moments" },
  { id: "summary", label: "Summary" },
  { id: "qa", label: "सवाल पूछें" },
  { id: "comment_summary", label: "Comment Summary" },
  { id: "tags", label: "Tags" }
];

const SOURCE_LABELS: Record<KeyMomentSource, string> = {
  youtube_chapters: "YouTube Chapters (वास्तविक)",
  description_timestamps: "Description Timestamps (वास्तविक)",
  most_replayed: "Most Replayed Peaks (वास्तविक)",
  none: ""
};

export default function AIStudioPanel({
  title,
  description,
  category,
  videoUrl,
  durationSec,
  comments,
  aiPack,
  onJumpTo,
  onSavePack,
  onClose
}: Props) {
  const [active, setActive] = useState<AIAction>("key_moments");
  const [question, setQuestion] = useState("");
  const [qaAnswer, setQaAnswer] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [remote, setRemote] = useState<RemoteAnalysis | null>(null);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const ytId = useMemo(() => extractYouTubeVideoId(videoUrl), [videoUrl]);

  // Run real zero-API-key video analysis automatically when panel opens or video changes
  useEffect(() => {
    setQaAnswer("");
    setSavedNotice(false);
    setFetchFailed(false);

    if (!ytId) {
      setRemote(null);
      setAnalyzing(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      try {
        controller.abort(new Error("Analysis timeout"));
      } catch {
        controller.abort();
      }
    }, 9000);

    setAnalyzing(true);
    setRemote(null);

    fetch(`/api/video-analysis?id=${encodeURIComponent(ytId)}`, {
      method: "GET",
      signal: controller.signal
    })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as RemoteAnalysis;
      })
      .then(data => {
        if (cancelled) return;
        setRemote(data);
      })
      .catch(() => {
        if (cancelled) return;
        setFetchFailed(true);
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (!cancelled) setAnalyzing(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      try {
        controller.abort();
      } catch {
        // ignore
      }
    };
  }, [ytId, videoUrl]);

  const effectiveDuration = Math.max(durationSec || 0, remote?.duration || 0);
  const effectiveDescription = (description || "").trim() || (remote?.description || "").trim();
  const effectiveAuthor = (remote?.author || "").trim();

  // Strictly real chapters/timestamps — ZERO synthetic/fake generation
  const { realChapters, chapterSource } = useMemo((): {
    realChapters: Chapter[];
    chapterSource: KeyMomentSource;
  } => {
    // 1) Official YouTube chapters from public watch page
    if (remote?.source === "youtube_chapters" && remote.chapters.length >= 2) {
      return { realChapters: remote.chapters, chapterSource: "youtube_chapters" };
    }

    // 2) Explicit creator timestamps inside MIVO description
    const fromMivoDesc = extractTimestampsFromText(description, effectiveDuration);
    if (fromMivoDesc.length >= 2) {
      return { realChapters: fromMivoDesc, chapterSource: "description_timestamps" };
    }

    // 3) Explicit creator timestamps inside YouTube original description
    if (remote?.source === "description_timestamps" && remote.chapters.length >= 2) {
      return { realChapters: remote.chapters, chapterSource: "description_timestamps" };
    }
    const fromYtDesc = extractTimestampsFromText(remote?.description, effectiveDuration);
    if (fromYtDesc.length >= 2) {
      return { realChapters: fromYtDesc, chapterSource: "description_timestamps" };
    }

    // 4) Real YouTube "Most Replayed" viewer heatmap peaks
    if (remote?.source === "most_replayed" && remote.chapters.length >= 1) {
      return { realChapters: remote.chapters, chapterSource: "most_replayed" };
    }

    // 5) Previously saved real chapters (already filtered against synthetic packs in parent)
    if (aiPack && aiPack.chapters.length >= 2) {
      return { realChapters: aiPack.chapters, chapterSource: "description_timestamps" };
    }

    return { realChapters: [], chapterSource: "none" };
  }, [remote, description, effectiveDuration, aiPack]);

  const realSummary = useMemo(
    () =>
      buildRealSummary({
        title: title || remote?.title || "",
        description: effectiveDescription,
        author: effectiveAuthor,
        category,
        durationSec: effectiveDuration,
        chapters: realChapters,
        chapterSource
      }),
    [title, remote?.title, effectiveDescription, effectiveAuthor, category, effectiveDuration, realChapters, chapterSource]
  );

  const commentSummary = useMemo(() => summarizeRealComments(comments), [comments]);

  const realTags = useMemo(() => {
    const basis = `${title || remote?.title || ""} ${effectiveDescription.slice(0, 200)}`.trim();
    if (!basis) return [];
    return generateHashtags(basis, category || "");
  }, [title, remote?.title, effectiveDescription, category]);

  const askQuestion = () => {
    if (!question.trim()) {
      setQaAnswer("");
      return;
    }
    setQaAnswer(
      answerFromRealMetadata(question, {
        title: title || remote?.title || "",
        description: effectiveDescription,
        author: effectiveAuthor,
        durationSec: effectiveDuration,
        chapters: realChapters,
        comments
      })
    );
  };

  const handleSave = () => {
    if (realChapters.length === 0) return;
    onSavePack({
      chapters: realChapters,
      hashtags: realTags,
      takeaways: []
    });
    setSavedNotice(true);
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
          <strong style={{ fontSize: 15, color: "#FFFFFF" }}>✨ AI Key Moments</strong>
          <span
            style={{
              fontSize: 11,
              color: "#5B21B6",
              background: "#F3E8FF",
              border: "1px solid #C4B5FD",
              borderRadius: 999,
              padding: "2px 8px"
            }}
          >
            Real Analysis · No API Key
          </span>
        </div>
        <button
          type="button"
          style={{ background: "none", border: 0, color: "#FFFFFF", fontSize: 18 }}
          onClick={onClose}
          aria-label="Close AI Key Moments"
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
            onClick={() => {
              setActive(act.id);
              setSavedNotice(false);
            }}
          >
            {act.label}
          </button>
        ))}
      </div>

      {active === "key_moments" && (
        <div style={{ marginTop: 12 }}>
          {analyzing && realChapters.length === 0 && (
            <p style={{ color: "#5B21B6", fontSize: 13, margin: 0 }}>
              वीडियो के वास्तविक Chapters और Timestamps जाँचे जा रहे हैं...
            </p>
          )}

          {!analyzing && realChapters.length > 0 && (
            <div>
              <div style={{ fontSize: 12, color: "#5B21B6", fontWeight: 600, marginBottom: 8 }}>
                {SOURCE_LABELS[chapterSource]} — टैप करके सीधे उसी समय पर जाएँ
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {realChapters.map(c => (
                  <button
                    key={`${c.time}-${c.label}`}
                    type="button"
                    className="keychip"
                    onClick={() => onJumpTo(c.time)}
                  >
                    <span className="stamp">{fmtStamp(c.time)}</span>
                    {c.label}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
                <button
                  type="button"
                  onClick={handleSave}
                  style={{
                    background: "#EDE9FE",
                    color: "#4C1D95",
                    border: "1px solid #C4B5FD",
                    borderRadius: 8,
                    padding: "7px 12px",
                    fontSize: 12.5,
                    fontWeight: 600
                  }}
                >
                  {savedNotice ? "✓ सेव हो गया" : "Chapters सेव करें"}
                </button>
                {effectiveDuration > 0 && (
                  <span style={{ fontSize: 12, color: "#6B7280" }}>
                    कुल अवधि: {fmtStamp(effectiveDuration)}
                  </span>
                )}
              </div>
            </div>
          )}

          {!analyzing && realChapters.length === 0 && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "#FAF8FF",
                border: "1px solid #DDD6FE",
                color: "#374151",
                fontSize: 13,
                lineHeight: 1.55
              }}
            >
              <div style={{ fontWeight: 700, color: "#4C1D95", marginBottom: 4 }}>
                इस वीडियो के लिए वास्तविक Key Moments / Timestamps उपलब्ध नहीं हैं।
              </div>
              <div>
                {ytId
                  ? fetchFailed
                    ? "YouTube डेटा अभी लोड नहीं हो पाया, और वीडियो के विवरण में कोई timestamp नहीं मिला। काल्पनिक समय-सीमा नहीं दिखाई जा रही।"
                    : "इस वीडियो के विवरण, YouTube chapters या replay data में कोई वास्तविक timestamp नहीं मिला। काल्पनिक समय-सीमा नहीं दिखाई जा रही।"
                  : "अपलोड किए गए वीडियो के विवरण में कोई timestamp (जैसे 0:00 Intro, 1:25 Main Topic) नहीं मिला। काल्पनिक समय-सीमा नहीं दिखाई जा रही।"}
              </div>
              {effectiveDuration > 0 && (
                <div style={{ marginTop: 6, fontSize: 12, color: "#5B21B6" }}>
                  वास्तविक अवधि: {fmtStamp(effectiveDuration)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {active === "summary" && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 10,
            background: "#FAF8FF",
            border: "1px solid #DDD6FE",
            color: "#0F0F0F",
            fontSize: 13.5,
            lineHeight: 1.6,
            whiteSpace: "pre-wrap"
          }}
        >
          {analyzing && !realSummary
            ? "वीडियो का वास्तविक विवरण पढ़ा जा रहा है..."
            : realSummary ||
              "इस वीडियो का विश्लेषण संभव नहीं है क्योंकि पर्याप्त विवरण या chapters उपलब्ध नहीं हैं। काल्पनिक सारांश नहीं दिखाया जा रहा।"}
        </div>
      )}

      {active === "qa" && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              type="text"
              value={question}
              onChange={e => setQuestion(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter") askQuestion();
              }}
              placeholder="वीडियो के विवरण / chapters से जुड़ा सवाल पूछें..."
              style={{
                flex: 1,
                minWidth: 0,
                background: "#FAF8FF",
                border: "1px solid #C4B5FD",
                borderRadius: 10,
                color: "#0F0F0F",
                padding: "9px 12px",
                fontSize: 13.5
              }}
            />
            <button
              type="button"
              disabled={!question.trim()}
              onClick={askQuestion}
              style={{
                background: "#6D28D9",
                color: "#fff",
                border: 0,
                borderRadius: 10,
                padding: "0 14px",
                fontWeight: 700,
                opacity: !question.trim() ? 0.6 : 1
              }}
            >
              पूछें
            </button>
          </div>
          {qaAnswer && (
            <div
              style={{
                marginTop: 10,
                padding: 12,
                borderRadius: 10,
                background: "#FAF8FF",
                border: "1px solid #DDD6FE",
                color: "#0F0F0F",
                fontSize: 13,
                lineHeight: 1.55,
                whiteSpace: "pre-wrap"
              }}
            >
              {qaAnswer}
            </div>
          )}
        </div>
      )}

      {active === "comment_summary" && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 10,
            background: "#FAF8FF",
            border: "1px solid #DDD6FE",
            color: "#0F0F0F",
            fontSize: 13.5,
            lineHeight: 1.6,
            whiteSpace: "pre-wrap"
          }}
        >
          {commentSummary}
        </div>
      )}

      {active === "tags" && (
        <div style={{ marginTop: 12 }}>
          {realTags.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {realTags.map(tag => (
                <span
                  key={tag}
                  style={{
                    background: "#EDE9FE",
                    border: "1px solid #C4B5FD",
                    borderRadius: 14,
                    padding: "4px 10px",
                    color: "#5B21B6",
                    fontSize: 12.5,
                    fontWeight: 600
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          ) : (
            <p style={{ color: "#374151", fontSize: 13, margin: 0 }}>
              Tags निकालने के लिए पर्याप्त शीर्षक या विवरण उपलब्ध नहीं है।
            </p>
          )}
        </div>
      )}
    </div>
  );
}
