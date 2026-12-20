
import React, { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string
);

type Comment = {
  id: string;
  user_id: string;
  video_id: string;
  content: string;
  parent_id: string | null;
  created_at: string;
};

type Props = {
  videoId: string;
};

export default function VideoActions({ videoId }: Props) {
  const [userId, setUserId] = useState<string | null>(null);
  const [reaction, setReaction] = useState<"like" | "dislike" | null>(null);
  const [likes, setLikes] = useState(0);
  const [dislikes, setDislikes] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    loadData();
  }, [videoId]);

  const loadData = async () => {
    setLoading(true);
    setMessage("");

    const { data: sessionData } = await supabase.auth.getUser();
    const currentUser = sessionData.user?.id ?? null;
    setUserId(currentUser);

    const { data: reactions, error: reactionError } = await supabase
      .from("video_reactions")
      .select("user_id, reaction")
      .eq("video_id", videoId);

    const { data: commentData, error: commentError } = await supabase
      .from("video_comments")
      .select("*")
      .eq("video_id", videoId)
      .order("created_at", { ascending: true });

    if (reactionError || commentError) {
      setMessage("डेटा लोड नहीं हुआ। Database सेटिंग जाँचें।");
      setLoading(false);
      return;
    }

    const rows = reactions || [];
    setLikes(rows.filter((r) => r.reaction === "like").length);
    setDislikes(rows.filter((r) => r.reaction === "dislike").length);

    const mine = rows.find((r) => r.user_id === currentUser);
    setReaction(mine?.reaction ?? null);
    setComments((commentData || []) as Comment[]);
    setLoading(false);
  };

  const react = async (type: "like" | "dislike") => {
    if (!userId) {
      setMessage("Like या Dislike करने के लिए Login करें।");
      return;
    }

    setMessage("");

    if (reaction === type) {
      const { error } = await supabase
        .from("video_reactions")
        .delete()
        .eq("video_id", videoId)
        .eq("user_id", userId);

      if (error) return setMessage(error.message);
    } else {
      const { error } = await supabase
        .from("video_reactions")
        .upsert(
          { video_id: videoId, user_id: userId, reaction: type },
          { onConflict: "video_id,user_id" }
        );

      if (error) return setMessage(error.message);
    }

    await loadData();
  };

  const addComment = async (parentId: string | null = null) => {
    const content = parentId ? replyText.trim() : commentText.trim();

    if (!userId) {
      setMessage("Comment करने के लिए Login करें।");
      return;
    }

    if (!content) return;

    const { error } = await supabase.from("video_comments").insert({
      video_id: videoId,
      user_id: userId,
      content,
      parent_id: parentId,
    });

    if (error) {
      setMessage("Comment सेव नहीं हुआ: " + error.message);
      return;
    }

    setCommentText("");
    setReplyText("");
    setReplyTo(null);
    await loadData();
  };

  const shareVideo = async () => {
    const url = `${window.location.origin}${window.location.pathname}?video=${encodeURIComponent(videoId)}`;

    try {
      if (navigator.share) {
        await navigator.share({ title: "MIVO Video", url });
      } else {
        await navigator.clipboard.writeText(url);
        setMessage("वीडियो लिंक Copy हो गया!");
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        setMessage("लिंक शेयर नहीं हो सका।");
      }
    }
  };

  const rootComments = comments.filter((c) => !c.parent_id);

  const buttonStyle = (selected = false): React.CSSProperties => ({
    background: selected ? "#493276" : "#252535",
    color: "white",
    border: "1px solid #39394b",
    borderRadius: 22,
    padding: "9px 15px",
    cursor: "pointer",
  });

  return (
    <section style={{
      marginTop: 18,
      padding: 15,
      background: "#171722",
      border: "1px solid #39394b",
      borderRadius: 14,
      color: "white"
    }}>
      <h3 style={{ marginTop: 0 }}>Video Actions</h3>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          style={buttonStyle(reaction === "like")}
          onClick={() => react("like")}
        >
          👍 Like {likes}
        </button>

        <button
          style={buttonStyle(reaction === "dislike")}
          onClick={() => react("dislike")}
        >
          👎 Dislike {dislikes}
        </button>

        <button style={buttonStyle()} onClick={shareVideo}>
          ↗ Share
        </button>
      </div>

      {message && (
        <p style={{ color: "#c4b5fd", fontSize: 13 }}>{message}</p>
      )}

      <h3>Comments ({comments.length})</h3>

      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          placeholder="अपना Comment लिखें..."
          style={{
            flex: 1,
            minWidth: 0,
            padding: 11,
            borderRadius: 8,
            background: "#09090f",
            color: "white",
            border: "1px solid #39394b"
          }}
        />
        <button
          onClick={() => addComment()}
          style={buttonStyle()}
        >
          Post
        </button>
      </div>

      {loading ? (
        <p style={{ color: "#aaa" }}>Loading...</p>
      ) : rootComments.length === 0 ? (
        <p style={{ color: "#aaa" }}>अभी कोई Comment नहीं है।</p>
      ) : (
        rootComments.map((comment) => (
          <div key={comment.id} style={{
            padding: 12,
            marginTop: 12,
            background: "#09090f",
            borderRadius: 9
          }}>
            <p style={{ margin: "0 0 8px", overflowWrap: "anywhere" }}>
              {comment.content}
            </p>

            <button
              style={buttonStyle()}
              onClick={() =>
                setReplyTo(replyTo === comment.id ? null : comment.id)
              }
            >
              Reply
            </button>

            {replyTo === comment.id && (
              <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                <input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply लिखें..."
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: 9,
                    background: "#171722",
                    color: "white",
                    border: "1px solid #39394b",
                    borderRadius: 7
                  }}
                />
                <button
                  style={buttonStyle()}
                  onClick={() => addComment(comment.id)}
                >
                  Send
                </button>
              </div>
            )}

            {comments
              .filter((c) => c.parent_id === comment.id)
              .map((reply) => (
                <div key={reply.id} style={{
                  marginTop: 10,
                  marginLeft: 15,
                  padding: 9,
                  borderLeft: "2px solid #8b5cf6"
                }}>
                  {reply.content}
                </div>
              ))}
          </div>
        ))
      )}
    </section>
  );
}
