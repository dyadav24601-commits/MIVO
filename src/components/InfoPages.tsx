import React, { useState } from "react";

export type InfoPageKey = "about" | "contact" | "privacy" | "terms";

export const INFO_PAGE_PATHS: Record<InfoPageKey, string> = {
  about: "/about",
  contact: "/contact",
  privacy: "/privacy",
  terms: "/terms"
};

export function getInfoPageFromPath(pathname: string): InfoPageKey | null {
  const clean = pathname.replace(/\/+$/, "").toLowerCase();
  if (clean === "/about") return "about";
  if (clean === "/contact") return "contact";
  if (clean === "/privacy") return "privacy";
  if (clean === "/terms") return "terms";
  return null;
}

const SUPPORT_EMAIL = "dy805400@gmail.com";

const pageWrap: React.CSSProperties = {
  maxWidth: 780,
  margin: "0 auto",
  padding: "20px 16px 88px",
  color: "#1F2937",
  lineHeight: 1.65
};

const cardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid #EDE9FE",
  borderRadius: 16,
  padding: "22px 20px",
  marginTop: 14
};

const h1Style: React.CSSProperties = {
  fontSize: 26,
  margin: "0 0 6px",
  color: "#0F0F0F",
  letterSpacing: "-0.02em"
};

const h2Style: React.CSSProperties = {
  fontSize: 17,
  margin: "20px 0 8px",
  color: "#0F0F0F"
};

const pStyle: React.CSSProperties = {
  fontSize: 14.5,
  color: "#374151",
  margin: "0 0 12px"
};

const ulStyle: React.CSSProperties = {
  margin: "0 0 14px",
  paddingLeft: 20,
  fontSize: 14.5,
  color: "#374151"
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#FAF8FF",
  color: "#0F0F0F",
  border: "1px solid #DDD6FE",
  borderRadius: 10,
  padding: "11px 12px",
  fontSize: 14,
  marginTop: 6,
  boxSizing: "border-box"
};

const NAV_ITEMS: { key: InfoPageKey; label: string }[] = [
  { key: "about", label: "About Us" },
  { key: "contact", label: "Contact" },
  { key: "privacy", label: "Privacy Policy" },
  { key: "terms", label: "Terms" }
];

export function SiteFooter({
  onOpenPage,
  compact = false
}: {
  onOpenPage: (page: InfoPageKey) => void;
  compact?: boolean;
}) {
  const handleLink = (e: React.MouseEvent<HTMLAnchorElement>, page: InfoPageKey) => {
    e.preventDefault();
    onOpenPage(page);
  };

  if (compact) {
    return (
      <footer
        aria-label="Legal and info links"
        style={{
          marginTop: "auto",
          padding: "14px 10px 6px",
          borderTop: "1px solid #EDE9FE",
          fontSize: 11.5,
          color: "#6B7280",
          display: "flex",
          flexDirection: "column",
          gap: 6
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px" }}>
          {NAV_ITEMS.map(item => (
            <a
              key={item.key}
              href={INFO_PAGE_PATHS[item.key]}
              onClick={e => handleLink(e, item.key)}
              style={{ color: "#6B7280", textDecoration: "none" }}
            >
              {item.label}
            </a>
          ))}
        </div>
        <div style={{ fontSize: 10.5, color: "#6B7280" }}>
          © {new Date().getFullYear()} MIVO
        </div>
      </footer>
    );
  }

  return (
    <footer
      aria-label="MIVO Footer"
      style={{
        marginTop: 28,
        padding: "20px 16px 88px",
        borderTop: "1px solid #EDE9FE",
        textAlign: "center",
        fontSize: 13,
        color: "#6B7280"
      }}
    >
      <nav
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "10px 20px",
          marginBottom: 10
        }}
      >
        {NAV_ITEMS.map(item => (
          <a
            key={item.key}
            href={INFO_PAGE_PATHS[item.key]}
            onClick={e => handleLink(e, item.key)}
            style={{ color: "#5B21B6", textDecoration: "none", fontWeight: 500 }}
          >
            {item.label}
          </a>
        ))}
      </nav>
      <p style={{ margin: 0, fontSize: 12, color: "#6B7280" }}>
        © {new Date().getFullYear()} MIVO · Created by Dipchend
      </p>
    </footer>
  );
}

export default function InfoPage({
  page,
  onNavigate,
  onBack
}: {
  page: InfoPageKey;
  onNavigate: (page: InfoPageKey) => void;
  onBack: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [formNote, setFormNote] = useState("");

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) {
      setFormNote("Please fill in your name, email, and message.");
      return;
    }
    const mailSubject = encodeURIComponent(
      `[MIVO Contact] ${subject.trim() || "General Inquiry"}`
    );
    const mailBody = encodeURIComponent(
      `Name: ${name.trim()}\nEmail: ${email.trim()}\n\n${message.trim()}`
    );
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${mailSubject}&body=${mailBody}`;
    setFormNote(
      `Thank you! Your email client should open with a draft addressed to ${SUPPORT_EMAIL}.`
    );
  };

  return (
    <section style={pageWrap} aria-label={`${page} page`}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 10
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            background: "#F3E8FF",
            color: "#0F0F0F",
            border: "1px solid #DDD6FE",
            borderRadius: 10,
            padding: "8px 14px",
            fontSize: 13.5,
            cursor: "pointer"
          }}
        >
          ← Back to MIVO
        </button>

        <nav style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {NAV_ITEMS.map(item => {
            const active = item.key === page;
            return (
              <a
                key={item.key}
                href={INFO_PAGE_PATHS[item.key]}
                onClick={e => {
                  e.preventDefault();
                  onNavigate(item.key);
                }}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  fontSize: 12.5,
                  textDecoration: "none",
                  background: active ? "#8b5cf6" : "#F3E8FF",
                  color: active ? "#fff" : "#5B21B6",
                  border: active ? "1px solid #a78bfa" : "1px solid #E9D5FF"
                }}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      </div>

      <article style={cardStyle}>
        {page === "about" && (
          <>
            <h1 style={h1Style}>About MIVO</h1>
            <p style={{ ...pStyle, color: "#6B7280", fontSize: 13 }}>
              A fast, creator-first video &amp; Shorts platform built in India.
            </p>
            <p style={pStyle}>
              MIVO is a modern video sharing and discovery platform founded and created by{" "}
              <strong style={{ color: "#0F0F0F" }}>Dipchend</strong>. Our goal is to make publishing
              long-form videos, vertical Shorts, and community updates effortless, mobile-friendly,
              and accessible to independent creators everywhere.
            </p>

            <h2 style={h2Style}>What You Can Do on MIVO</h2>
            <ul style={ulStyle}>
              <li>Watch curated long-form videos and vertical Shorts on any device.</li>
              <li>Publish videos directly by pasting any YouTube or YouTube Shorts link — fast, free, and instant.</li>
              <li>Upload short original clips (up to 20 MB) or record directly from your camera.</li>
              <li>Grow your channel with custom banners, bios, community posts, likes, comments, and playlists.</li>
              <li>Use MIVO AI Studio for Hindi captions, summaries, titles, chapters, and Shorts ideas.</li>
            </ul>

            <h2 style={h2Style}>Zero-Cost Creator Focus</h2>
            <p style={pStyle}>
              MIVO is designed to remain lightweight and sustainable by supporting privacy-enhanced
              YouTube embeds alongside short direct uploads. That means creators can showcase their
              content without hitting storage walls or slow buffering.
            </p>

            <h2 style={h2Style}>Get in Touch</h2>
            <p style={pStyle}>
              Have feedback, a bug report, or a partnership inquiry? Visit our{" "}
              <a
                href="/contact"
                onClick={e => {
                  e.preventDefault();
                  onNavigate("contact");
                }}
                style={{ color: "#a78bfa" }}
              >
                Contact page
              </a>{" "}
              or email us at{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: "#a78bfa" }}>
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </>
        )}

        {page === "contact" && (
          <>
            <h1 style={h1Style}>Contact Us</h1>
            <p style={{ ...pStyle, color: "#6B7280", fontSize: 13 }}>
              Questions, feedback, copyright requests, or support inquiries.
            </p>
            <p style={pStyle}>
              You can reach the MIVO team directly at{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: "#a78bfa", fontWeight: 600 }}>
                {SUPPORT_EMAIL}
              </a>{" "}
              or use the quick form below. We aim to respond within 2 business days.
            </p>

            <form onSubmit={handleContactSubmit} style={{ marginTop: 14 }}>
              <label style={{ display: "block", fontSize: 13, color: "#374151", marginBottom: 12 }}>
                Your Name
                <input
                  type="text"
                  required
                  style={inputStyle}
                  placeholder="Enter your name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </label>

              <label style={{ display: "block", fontSize: 13, color: "#374151", marginBottom: 12 }}>
                Your Email
                <input
                  type="email"
                  required
                  style={inputStyle}
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </label>

              <label style={{ display: "block", fontSize: 13, color: "#374151", marginBottom: 12 }}>
                Subject
                <input
                  type="text"
                  style={inputStyle}
                  placeholder="Feedback, Creator Support, Copyright, etc."
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                />
              </label>

              <label style={{ display: "block", fontSize: 13, color: "#374151", marginBottom: 14 }}>
                Message
                <textarea
                  required
                  rows={5}
                  style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }}
                  placeholder="Tell us how we can help..."
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                />
              </label>

              <button
                type="submit"
                style={{
                  background: "#8b5cf6",
                  color: "#fff",
                  border: 0,
                  borderRadius: 10,
                  padding: "11px 20px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Send Message
              </button>

              {formNote && (
                <p style={{ ...pStyle, color: "#5B21B6", marginTop: 12, marginBottom: 0 }}>
                  {formNote}
                </p>
              )}
            </form>
          </>
        )}

        {page === "privacy" && (
          <>
            <h1 style={h1Style}>Privacy Policy</h1>
            <p style={{ ...pStyle, color: "#6B7280", fontSize: 13 }}>
              Last updated: December 24, 2026
            </p>
            <p style={pStyle}>
              MIVO (&ldquo;we&rdquo;, &ldquo;our&rdquo;, &ldquo;us&rdquo;) respects your privacy.
              This Privacy Policy explains what information we collect, how we use it, and how
              cookies and third-party advertising services (including Google AdSense) work on MIVO.
            </p>

            <h2 style={h2Style}>1. Information We Collect</h2>
            <ul style={ulStyle}>
              <li>
                <strong>Account Information:</strong> When you sign up or log in via Supabase Auth,
                we store your email address, display name, username, avatar/banner URLs, and optional
                profile bio or social links that you choose to provide.
              </li>
              <li>
                <strong>Content You Publish:</strong> Videos, embedded links, thumbnails, titles,
                descriptions, comments, likes, subscriptions, playlists, and community posts.
              </li>
              <li>
                <strong>Local Preferences:</strong> Settings such as watch history, muted state,
                and playback preferences may be stored locally in your browser via{" "}
                <code>localStorage</code>.
              </li>
              <li>
                <strong>Anonymous Analytics:</strong> We collect aggregated, non-personally
                identifiable video metrics (such as view counts, device category, traffic source,
                and approximate region) to help creators understand video performance.
              </li>
            </ul>

            <h2 style={h2Style}>2. Cookies &amp; Third-Party Advertising (Google AdSense)</h2>
            <p style={pStyle}>
              MIVO may display advertisements served by third-party ad networks, including{" "}
              <strong>Google AdSense</strong>. These third-party vendors, including Google, use
              cookies and similar technologies to serve ads based on your prior visits to MIVO or
              other websites.
            </p>
            <ul style={ulStyle}>
              <li>
                Google&apos;s use of advertising cookies enables it and its partners to serve ads
                to users based on their visit to this site and/or other sites on the Internet.
              </li>
              <li>
                You may opt out of personalized advertising by visiting{" "}
                <a
                  href="https://www.google.com/settings/ads"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#a78bfa" }}
                >
                  Google Ads Settings
                </a>
                . You can also opt out of third-party vendor cookies for personalized advertising
                at{" "}
                <a
                  href="https://www.aboutads.info/choices/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#a78bfa" }}
                >
                  aboutads.info
                </a>
                .
              </li>
              <li>
                You can disable or clear cookies anytime in your browser settings, though some site
                features may require local storage or session cookies to function properly.
              </li>
            </ul>

            <h2 style={h2Style}>3. Embedded YouTube Content</h2>
            <p style={pStyle}>
              Some videos and Shorts on MIVO are embedded from YouTube using YouTube&apos;s
              privacy-enhanced mode (<code>youtube-nocookie.com</code>). When you play an embedded
              video, YouTube/Google may collect technical information in accordance with{" "}
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#a78bfa" }}
              >
                Google&apos;s Privacy Policy
              </a>
              .
            </p>

            <h2 style={h2Style}>4. How We Use Information</h2>
            <ul style={ulStyle}>
              <li>To provide, maintain, and secure user accounts and video playback.</li>
              <li>To protect AI Studio endpoints against abuse through authentication and rate limits.</li>
              <li>To provide creator analytics and improve site performance.</li>
              <li>To comply with legal obligations and enforce our Terms &amp; Conditions.</li>
            </ul>

            <h2 style={h2Style}>5. Data Retention &amp; Your Choices</h2>
            <p style={pStyle}>
              You may edit or delete your published videos, comments, and profile information at
              any time. To request deletion of your account data, please contact us at{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: "#a78bfa" }}>
                {SUPPORT_EMAIL}
              </a>
              .
            </p>

            <h2 style={h2Style}>6. Children&apos;s Privacy</h2>
            <p style={pStyle}>
              MIVO is not intended for children under the age of 13. We do not knowingly collect
              personal information from children under 13.
            </p>
          </>
        )}

        {page === "terms" && (
          <>
            <h1 style={h1Style}>Terms &amp; Conditions</h1>
            <p style={{ ...pStyle, color: "#6B7280", fontSize: 13 }}>
              Last updated: December 24, 2026
            </p>
            <p style={pStyle}>
              By accessing or using MIVO, you agree to be bound by these Terms &amp; Conditions. If
              you do not agree with any part of these terms, please discontinue using the platform.
            </p>

            <h2 style={h2Style}>1. Accounts &amp; Security</h2>
            <p style={pStyle}>
              You are responsible for maintaining the confidentiality of your account credentials
              and for all activity that occurs under your account. Do not share passwords or use
              automated scripts to abuse MIVO services.
            </p>

            <h2 style={h2Style}>2. User Content &amp; Embedded Videos</h2>
            <ul style={ulStyle}>
              <li>
                You retain ownership of the original content you upload directly to MIVO (up to 20 MB
                per file for short clips).
              </li>
              <li>
                By publishing a YouTube or YouTube Shorts link, you confirm that the video is
                publicly embeddable and agree to comply with the YouTube Terms of Service.
              </li>
              <li>
                You may not upload or link unlawful, hateful, harassing, sexually explicit,
                misleading, or copyright-infringing content.
              </li>
            </ul>

            <h2 style={h2Style}>3. AI Studio Fair Use</h2>
            <p style={pStyle}>
              AI-generated suggestions (captions, summaries, chapters, titles, and Shorts ideas) are
              provided for convenience and may not always be accurate. To keep free AI features
              available for everyone, usage is limited to <strong>5 requests per user per day</strong>.
            </p>

            <h2 style={h2Style}>4. Copyright &amp; Removal Requests</h2>
            <p style={pStyle}>
              If you believe content on MIVO infringes your copyright, please contact us at{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: "#a78bfa" }}>
                {SUPPORT_EMAIL}
              </a>{" "}
              with the video URL and proof of ownership, and we will review and remove infringing
              material promptly.
            </p>

            <h2 style={h2Style}>5. Advertising &amp; Availability</h2>
            <p style={pStyle}>
              MIVO may display advertisements to support platform hosting and operations. We strive
              for high availability but provide the service &ldquo;as is&rdquo; without warranties
              of any kind.
            </p>

            <h2 style={h2Style}>6. Changes to These Terms</h2>
            <p style={pStyle}>
              We may update these Terms &amp; Conditions from time to time. Continued use of MIVO
              after changes are posted constitutes acceptance of the revised terms.
            </p>
          </>
        )}
      </article>
    </section>
  );
}
