import { useEffect, useState } from "react";

type OfflinePageProps = {
  offline?: boolean;
  retrying?: boolean;
  message?: string;
  onRetry: () => void;
};

export default function OfflinePage({
  offline = true,
  retrying = false,
  message,
  onRetry
}: OfflinePageProps) {
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    if (!retrying) {
      setPulse(false);
      return;
    }
    setPulse(true);
  }, [retrying]);

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid="mivo-offline-page"
      style={{
        width: "100%",
        minHeight: "calc(100dvh - 180px)",
        background: "linear-gradient(180deg, #FAF8FF 0%, #FFFFFF 45%, #F5F3FF 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "28px 18px 110px",
        boxSizing: "border-box"
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 380,
          background: "#FFFFFF",
          border: "1px solid #E9D5FF",
          borderRadius: 24,
          padding: "30px 22px 26px",
          textAlign: "center",
          boxShadow: "0 14px 36px rgba(109, 40, 217, 0.10)"
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: 84,
            height: 84,
            borderRadius: "50%",
            margin: "0 auto 18px",
            background: "linear-gradient(135deg, #F3E8FF 0%, #EDE9FE 100%)",
            border: "1.5px solid #DDD6FE",
            display: "grid",
            placeItems: "center",
            boxShadow: "0 8px 20px rgba(124, 58, 237, 0.14)"
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="40"
            height="40"
            fill="none"
            stroke="#6D28D9"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 2l20 20" />
            <path d="M8.5 16.5a5 5 0 0 1 7 0" />
            <path d="M5 13a10 10 0 0 1 5.17-2.69" />
            <path d="M16.72 11.06A10 10 0 0 1 19 13" />
            <path d="M1.42 9a16 16 0 0 1 4.7-2.88" />
            <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
            <circle cx="12" cy="20" r="1" fill="#6D28D9" stroke="none" />
          </svg>
        </div>

        <h2
          style={{
            margin: "0 0 8px",
            fontSize: 20,
            fontWeight: 800,
            color: "#1E1B4B",
            letterSpacing: "-0.02em"
          }}
        >
          No Internet Connection
        </h2>

        <p
          style={{
            margin: "0 0 6px",
            fontSize: 13.5,
            color: "#4B5563",
            lineHeight: 1.5
          }}
        >
          {message ||
            (offline
              ? "इंटरनेट कनेक्शन बंद है। कृपया Wi-Fi या मोबाइल डेटा चालू करें।"
              : "वीडियो लोड नहीं हो सके। कृपया अपना नेटवर्क जाँचें और दोबारा कोशिश करें।")}
        </p>

        <p
          style={{
            margin: "0 0 20px",
            fontSize: 12,
            color: "#6D28D9",
            fontWeight: 600
          }}
        >
          कनेक्शन वापस आते ही फीड और सही गिनती अपने-आप लोड हो जाएगी।
        </p>

        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          style={{
            width: "100%",
            height: 46,
            borderRadius: 999,
            border: 0,
            background: "linear-gradient(135deg, #7C3AED 0%, #5B21B6 100%)",
            color: "#FFFFFF",
            fontSize: 14.5,
            fontWeight: 700,
            cursor: retrying ? "not-allowed" : "pointer",
            opacity: retrying ? 0.78 : 1,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            boxShadow: "0 8px 20px rgba(109, 40, 217, 0.28)"
          }}
        >
          {pulse && (
            <span
              aria-hidden="true"
              style={{
                width: 15,
                height: 15,
                borderRadius: "50%",
                border: "2px solid rgba(255,255,255,0.4)",
                borderTopColor: "#FFFFFF",
                animation: "mivoSpin 0.75s linear infinite",
                display: "inline-block"
              }}
            />
          )}
          <span>{retrying ? "Checking connection..." : "Retry"}</span>
        </button>
      </div>
    </section>
  );
}
