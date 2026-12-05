"use client";

import { useState } from "react";
import {
  ArrowsClockwise,
  ThumbsDown,
  ThumbsUp,
} from "@phosphor-icons/react";

interface ResponseFeedbackProps {
  requestId: string;
  onRegenerate: () => void;
}

type Rating = "up" | "down";

/**
 * Thumbs up/down and Regenerate for a Playground response.
 *
 * Ratings are sent to POST /api/v1/feedback; Regenerate re-runs the
 * prompt with `regenerate_of`, which records an implicit negative signal
 * for this response. Both train Attentra's router.
 */
export default function ResponseFeedback({
  requestId,
  onRegenerate,
}: ResponseFeedbackProps) {
  const [rating, setRating] = useState<Rating | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(next: Rating) {
    if (saving || rating === next) return;

    setSaving(true);
    setFailed(false);

    try {
      const response = await fetch("/api/v1/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request_id: requestId,
          rating: next,
          source: "playground",
        }),
      });

      if (!response.ok) throw new Error(`Feedback failed (${response.status})`);
      setRating(next);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const buttonBase =
    "flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-medium transition-colors disabled:opacity-50";
  const idle =
    "border-[var(--color-border)] text-[var(--color-foreground-secondary)] hover:text-[var(--color-foreground)]";
  const active =
    "border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] text-[var(--color-accent)]";

  return (
    <section className="flex flex-col gap-3 rounded-[22px] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="font-mono text-[9px] uppercase tracking-[0.13em] text-[var(--color-foreground-muted)]">
          Rate this answer
        </div>

        <div className="mt-1 text-[11px] text-[var(--color-foreground-secondary)]">
          {failed
            ? "Feedback could not be saved. Try again."
            : rating
              ? "Thanks. Attentra uses this to route better."
              : "Your rating helps Attentra pick better, cheaper models."}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Good answer"
          aria-pressed={rating === "up"}
          disabled={saving}
          onClick={() => submit("up")}
          className={`${buttonBase} ${rating === "up" ? active : idle}`}
        >
          <ThumbsUp size={13} weight={rating === "up" ? "fill" : "regular"} />
          Good
        </button>

        <button
          type="button"
          aria-label="Bad answer"
          aria-pressed={rating === "down"}
          disabled={saving}
          onClick={() => submit("down")}
          className={`${buttonBase} ${rating === "down" ? active : idle}`}
        >
          <ThumbsDown size={13} weight={rating === "down" ? "fill" : "regular"} />
          Bad
        </button>

        <button
          type="button"
          onClick={onRegenerate}
          className={`${buttonBase} ${idle}`}
        >
          <ArrowsClockwise size={13} />
          Regenerate
        </button>
      </div>
    </section>
  );
}
