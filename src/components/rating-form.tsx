"use client";

import { useState } from "react";
import { rateRider } from "@/app/actions";
import { ActionForm, SubmitButton } from "./forms";
import { inputClass } from "./ui";

export function RatingForm({ rideId, userId, name, current }: { rideId: string; userId: string; name: string; current?: number }) {
  const [stars, setStars] = useState(current ?? 0);
  const [editing, setEditing] = useState(!current);
  if (!editing)
    return (
      <p className="text-xs text-slate-500">
        You rated {name} {"★".repeat(current ?? 0)}.{" "}
        <button type="button" className="underline" onClick={() => setEditing(true)}>Change</button>
      </p>
    );
  return (
    <ActionForm action={rateRider} className="space-y-2">
      <input type="hidden" name="rideId" value={rideId} />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="stars" value={stars || ""} />
      <div className="flex items-center gap-2 text-sm">
        <span>How was riding with {name}?</span>
        <span role="radiogroup" aria-label="Rating" className="flex">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={stars === n}
              aria-label={`${n} star${n > 1 ? "s" : ""}`}
              onClick={() => setStars(n)}
              className={`px-0.5 text-xl leading-none ${n <= stars ? "text-amber-500" : "text-slate-300 dark:text-slate-600"}`}
            >
              ★
            </button>
          ))}
        </span>
      </div>
      {stars > 0 && stars <= 3 && (
        <textarea name="comment" maxLength={500} rows={2} placeholder="What could have gone better? Only UniConnect staff see this." className={inputClass} />
      )}
      {stars > 0 && <SubmitButton variant="secondary">Save rating</SubmitButton>}
    </ActionForm>
  );
}
